// --- CONFIGURACIÓN ---
const MODULE_SIZE = 512;
const FRAME_SIZE = 64;
const FRAMES_PER_MODULE = 8;
const MAX_PROCESSES = 10;

let modules = [];
let processes = [];
let processIdCounter = 1;
let lastAllocatedModule = 0;
let lastAllocatedFrame = 0;

const windowsProcesses = ["chrome.exe", "taskmgr.exe", "svchost.exe", "explorer.exe", "cmd.exe", "powershell.exe", "notepad.exe", "spoolsv.exe", "csrss.exe", "winlogon.exe", "services.exe", "lsass.exe", "dwm.exe", "fontdrvhost.exe", "System"];

const algorithmsInfo = {
    first: { title: "Primer Ajuste", text: "<strong>Definición:</strong> Asigna el primer espacio disponible.<br><strong>Tipo:</strong> Contigua.<br><strong>Estado del residuo:</strong> <em>Libre - Disponible para usar</em>." },
    next: { title: "Siguiente Ajuste", text: "<strong>Definición:</strong> Busca a partir de la última asignación.<br><strong>Tipo:</strong> Contigua.<br><strong>Estado del residuo:</strong> <em>Libre - Disponible para usar</em>." },
    best: { title: "Mejor Ajuste", text: "<strong>Definición:</strong> Busca el marco que deje el MENOR residuo.<br><strong>Tipo:</strong> Contigua.<br><strong>Estado del residuo:</strong> <em>Libre - Disponible para usar</em>." },
    worst: { title: "Peor Ajuste", text: "<strong>Definición:</strong> Busca el marco que deje el MAYOR residuo.<br><strong>Tipo:</strong> Contigua.<br><strong>Estado del residuo:</strong> <em>Libre - Disponible para usar</em>." },
    paging: { title: "Paginación (64MB)", text: "<strong>Definición:</strong> Divide en páginas exactas. Si no llena el marco, se bloquea el resto.<br><strong>Tipo:</strong> No Contigua.<br><strong>Estado del residuo:</strong> <em>Libre - No se puede usar (Fragmentación interna)</em>." },
    segmentation: { title: "Segmentación", text: "<strong>Definición:</strong> Asigna bloques según la lógica, ajustándose dinámicamente.<br><strong>Tipo:</strong> No Contigua.<br><strong>Estado del residuo:</strong> <em>Libre - Disponible para usar</em>." }
};

document.addEventListener('DOMContentLoaded', () => {
    initProcessesDropdown();
    addRamModule();
    setupEventListeners();
    updateUI();
});

function initProcessesDropdown() {
    const select = document.getElementById('process-select');
    windowsProcesses.forEach(proc => select.appendChild(new Option(proc, proc)));
}

function addRamModule() {
    let newModule = { id: modules.length, frames: [] };
    for(let i = 0; i < FRAMES_PER_MODULE; i++) newModule.frames.push({ id: i, used: 0, locked: false, blocks: [] });
    modules.push(newModule);
    updateUI();
}

function removeRamModule() {
    if (modules.length > 1) {
        modules.pop();
        reMapProcesses(document.getElementById('algo-select').value); // Re-mapear al quitar RAM
    } else alert("Mínimo un módulo de RAM requerido.");
}

function setupEventListeners() {
    document.getElementById('btn-add-ram').addEventListener('click', addRamModule);
    document.getElementById('btn-rm-ram').addEventListener('click', removeRamModule);
    document.getElementById('btn-add-process').addEventListener('click', handleAddProcessClick);
    
    document.getElementById('algo-select').addEventListener('change', (e) => {
        const info = algorithmsInfo[e.target.value];
        document.getElementById('theory-title').innerText = info.title;
        document.getElementById('theory-text').innerHTML = info.text;
        reMapProcesses(e.target.value); // <--- LÓGICA DE RE-MAPEO EN FRÍO
    });
}

// --- CORE: LÓGICA DE RE-MAPEO DINÁMICO ---
function reMapProcesses(newAlgo) {
    let activeProcesses = processes.filter(p => p.status === 'En Proceso');
    
    // Limpiar RAM física completamente
    modules.forEach(m => m.frames.forEach(f => { f.used = 0; f.locked = false; f.blocks = []; }));
    lastAllocatedModule = 0; lastAllocatedFrame = 0;

    let rejectedList = [];

    // Re-inyectar procesos uno a uno
    activeProcesses.forEach(proc => {
        let success = allocateCoreLogic(proc.id, proc.name, proc.size, newAlgo);
        if (success) {
            proc.algo = newAlgo; // Actualiza el algoritmo en el historial
        } else {
            proc.status = 'Rechazado';
            rejectedList.push(proc.name);
        }
    });

    if (rejectedList.length > 0) {
        alert(`RE-MAPEO FALLIDO para los siguientes procesos por ineficiencia del algoritmo o falta de espacio:\n\n${rejectedList.join('\n')}\n\nHan sido marcados como Rechazados.`);
    }
    
    updateUI();
}

function handleAddProcessClick() {
    const activeCount = processes.filter(p => p.status === 'En Proceso').length;
    if (activeCount >= MAX_PROCESSES) return alert(`Límite: Max ${MAX_PROCESSES} procesos activos.`);

    const name = document.getElementById('process-select').value;
    const size = parseInt(document.getElementById('process-size').value);
    const algo = document.getElementById('algo-select').value;

    if (isNaN(size) || size <= 0) return alert("Tamaño inválido.");

    let success = allocateCoreLogic(processIdCounter, name, size, algo);

    if (success) {
        processes.push({ id: processIdCounter, name, size, algo, status: 'En Proceso' });
        processIdCounter++;
        updateUI();
    } else {
        alert("Error: Memoria insuficiente o fragmentada. El proceso no cabe.");
    }
}

// --- ALGORITMOS DE ASIGNACIÓN MATEMÁTICA ---
function allocateCoreLogic(pid, name, totalSize, algo) {
    let remainingSize = totalSize;
    let tempModules = JSON.parse(JSON.stringify(modules)); // Simular en buffer
    let tempLastMod = lastAllocatedModule;
    let tempLastFrame = lastAllocatedFrame;

    while (remainingSize > 0) {
        let chunk = Math.min(remainingSize, FRAME_SIZE);
        let targetMod = -1, targetFrame = -1;
        let bestValue = (algo === 'best') ? Infinity : -1;

        for (let m = 0; m < tempModules.length; m++) {
            let mIdx = (algo === 'next') ? (tempLastMod + m) % tempModules.length : m;
            let module = tempModules[mIdx];

            for (let f = 0; f < FRAMES_PER_MODULE; f++) {
                if (m === 0 && f < tempLastFrame && algo === 'next') continue;
                
                let frame = module.frames[f];
                if (frame.locked) continue; // Si Paginación bloqueó el marco, ignorar

                let available = FRAME_SIZE - frame.used;

                if (algo === 'paging' && frame.used > 0) continue; // Paginación exige marcos vacíos

                if (available >= chunk || (algo === 'paging' && available === FRAME_SIZE)) {
                    // Seleccionar según el algoritmo
                    if (algo === 'first' || algo === 'next' || algo === 'segmentation' || algo === 'paging') {
                        targetMod = mIdx; targetFrame = f; break;
                    } else if (algo === 'best') {
                        if (available < bestValue) { bestValue = available; targetMod = mIdx; targetFrame = f; }
                    } else if (algo === 'worst') {
                        if (available > bestValue) { bestValue = available; targetMod = mIdx; targetFrame = f; }
                    }
                }
            }
            if (targetMod !== -1 && (algo === 'first' || algo === 'next' || algo === 'segmentation' || algo === 'paging')) break;
        }

        if (targetMod !== -1) {
            let frame = tempModules[targetMod].frames[targetFrame];
            frame.used += chunk;
            frame.blocks.push({ pid, name, size: chunk });
            
            // Si es paginación y sobra espacio, bloqueamos el resto del marco
            if (algo === 'paging' && frame.used < FRAME_SIZE) frame.locked = true;

            remainingSize -= chunk;
            tempLastMod = targetMod;
            tempLastFrame = targetFrame;
        } else {
            return false; // Rollback: No hay espacio para este chunk
        }
    }

    // Commit changes
    modules = tempModules;
    lastAllocatedModule = tempLastMod;
    lastAllocatedFrame = tempLastFrame;
    return true;
}

function terminateProcess(pid) {
    modules.forEach(m => m.frames.forEach(f => {
        f.blocks = f.blocks.filter(b => b.pid !== pid);
        f.used = f.blocks.reduce((sum, b) => sum + b.size, 0);
        if (f.used === 0) f.locked = false; // Liberar bloqueo de paginación
    }));
    let proc = processes.find(p => p.id === pid);
    if(proc) proc.status = 'Finalizado';
    updateUI();
}

// --- RENDERIZADO VISUAL EXPLÍCITO ---
function updateUI() {
    const totalRam = modules.length * MODULE_SIZE;
    document.getElementById('total-ram-display').textContent = totalRam;
    const algo = document.getElementById('algo-select').value;
    const rack = document.getElementById('ram-rack');
    rack.innerHTML = '';

    let totalOccupied = 0; let totalWasted = 0;

    modules.forEach((module, mIndex) => {
        const modDiv = document.createElement('div');
        modDiv.className = 'ram-module';

        module.frames.forEach((frame, fIndex) => {
            const frameDiv = document.createElement('div');
            frameDiv.className = 'frame';
            frameDiv.innerHTML = `<div class="frame-title">M${mIndex}-F${fIndex}</div>`;

            frame.blocks.forEach(block => {
                const bDiv = document.createElement('div');
                bDiv.className = 'block block-occupied';
                let pct = ((block.size / FRAME_SIZE) * 100).toFixed(0);
                bDiv.style.height = `${pct}%`;
                bDiv.innerHTML = `<span>Ocupado: ${block.name}</span><span>${block.size} MB (${pct}%)</span>`;
                bDiv.onclick = () => terminateProcess(block.pid);
                frameDiv.appendChild(bDiv);
                totalOccupied += block.size;
            });

            let freeSpace = FRAME_SIZE - frame.used;
            if (freeSpace > 0) {
                const freeDiv = document.createElement('div');
                freeDiv.style.height = `${(freeSpace / FRAME_SIZE) * 100}%`;
                
                if (frame.locked || (algo === 'paging' && frame.used > 0)) {
                    freeDiv.className = 'block block-free-wasted';
                    freeDiv.innerHTML = `<span>Libre - No se puede usar</span><span>${freeSpace} MB</span>`;
                    totalWasted += freeSpace;
                } else {
                    freeDiv.className = 'block block-free-usable';
                    freeDiv.innerHTML = `<span>Libre - Disponible para usar</span><span>${freeSpace} MB</span>`;
                }
                frameDiv.appendChild(freeDiv);
            }
            modDiv.appendChild(frameDiv);
        });
        rack.appendChild(modDiv);
    });

    let totalFree = totalRam - totalOccupied - totalWasted;
    updateBar('occupied', totalOccupied, totalRam);
    updateBar('free', totalFree, totalRam);
    updateBar('wasted', totalWasted, totalRam);
    
    updateHistoryTable();
}

function updateBar(type, value, total) {
    let pct = total > 0 ? ((value / total) * 100).toFixed(1) : 0;
    document.getElementById(`val-${type}`).textContent = `${value} MB (${pct}%)`;
    document.getElementById(`bar-${type}`).style.width = `${pct}%`;
}

function updateHistoryTable() {
    const tbody = document.querySelector('#history-table tbody');
    tbody.innerHTML = '';
    [...processes].reverse().forEach(p => {
        const tr = document.createElement('tr');
        let statusClass = p.status === 'En Proceso' ? 'status-active' : (p.status === 'Rechazado' ? 'status-rejected' : 'status-finished');
        let btn = p.status === 'En Proceso' ? `<button class="kill-btn" onclick="terminateProcess(${p.id})">Terminar</button>` : '-';
        tr.innerHTML = `<td>${p.id}</td><td>${p.name}</td><td>${p.size}</td><td>${p.algo}</td><td class="${statusClass}">${p.status}</td><td>${btn}</td>`;
        tbody.appendChild(tr);
    });
}