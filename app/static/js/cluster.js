/**
 * BotClusters Pro 8.1 - Client Interactive Controller
 * Maintainer: Goutham Josh
 */

let socket;
let updateInterval;
let reconnectAttempts = 0;
const MAX_RECONNECT_ATTEMPTS = 5;

let allProcesses = [];
let currentFilter = 'all';
let currentSearchQuery = '';
let currentSort = 'slot';

let currentViewingProcess = null;
let currentConsoleProcess = null;

document.addEventListener('DOMContentLoaded', function () {
    initSocket();
    initGlobalEvents();
    loadCronSetting();
});

// ── SocketIO Initialization ─────────────────────────────────────
function initSocket() {
    socket = io({
        reconnection: true,
        reconnectionDelay: 1000,
        reconnectionDelayMax: 5000,
        reconnectionAttempts: Infinity
    });

    socket.on('connect', function () {
        console.log('[BotClusters] Connected to SocketIO');
        reconnectAttempts = 0;
        requestStatus();
        if (updateInterval) clearInterval(updateInterval);
        updateInterval = setInterval(requestStatus, 3000);
    });

    socket.on('disconnect', function () {
        console.warn('[BotClusters] Disconnected from SocketIO');
        if (updateInterval) clearInterval(updateInterval);
    });

    socket.on('connect_error', function (err) {
        console.warn('[BotClusters] SocketIO connection error:', err);
        reconnectAttempts++;
    });

    socket.on('status_update', function (data) {
        if (data && data.status === 'error' && data.message === 'Unauthorized') {
            window.location.href = '/login';
            return;
        }

        if (data.system) {
            updateSystemBar(data.system);
        }
        showHealthNotices(data);

        if (data.processes && Array.isArray(data.processes)) {
            allProcesses = data.processes;
            renderBotDashboard();
        } else {
            renderEmptyState();
        }
    });
}

let _noticeShown = {};
function showHealthNotices(data) {
    if (data.default_password && !_noticeShown.pw) {
        _noticeShown.pw = true;
        showToast('Security: you still use a default dashboard password. Change it in Settings (gear icon).', 'error');
    }
    // Supervisor status banner (replaces the old raw-error toast)
    const banner = document.getElementById('supervisor-banner');
    const msg = data.supervisor_error || data.supervisor_warning;
    if (banner) {
        if (msg) {
            banner.textContent = '⏳ ' + msg + ' Retrying automatically…';
            banner.className = 'supervisor-banner ' + (data.supervisor_error ? 'error' : 'warn');
            banner.style.display = 'block';
            _noticeShown.supDown = true;
        } else {
            banner.style.display = 'none';
            if (_noticeShown.supDown) {
                _noticeShown.supDown = false;
                showToast('Supervisor is back online', 'success');
            }
        }
    }
}

// Keyboard shortcuts: "/" search, "n" new bot, "r" refresh
document.addEventListener('keydown', function (e) {
    const t = e.target;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    if (document.querySelector('.modal.show, .modal.active, .modal[style*="display: flex"], .modal[style*="display: block"]')) return;
    if (e.key === '/') {
        const el = document.getElementById('bot-search-input');
        if (el) { e.preventDefault(); el.focus(); }
    } else if (e.key === 'n' && typeof openAddBotModal === 'function') {
        e.preventDefault(); openAddBotModal();
    } else if (e.key === 'r') {
        requestStatus(); showToast('Refreshing…', 'info');
    }
});

function sparkline(values, color) {
    if (!values || values.length < 2) return '<svg viewBox="0 0 100 26" preserveAspectRatio="none"></svg>';
    const max = Math.max(...values), min = Math.min(...values);
    const span = (max - min) || 1;
    const pts = values.map((v, i) => {
        const x = (i / (values.length - 1)) * 100;
        const y = 24 - ((v - min) / span) * 22;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');
    return `<svg viewBox="0 0 100 26" preserveAspectRatio="none"><polyline fill="none" stroke="${color}" stroke-width="1.6" vector-effect="non-scaling-stroke" points="${pts}"/></svg>`;
}

function isFailedState(p) {
    return Boolean(p.auto_paused) || ['FATAL', 'BACKOFF', 'SETUP_FAILED'].includes(p.status);
}

function requestStatus() {
    if (socket && socket.connected) {
        socket.emit('request_status');
    } else {
        socket.connect();
    }
}

// ── Global DOM Events ───────────────────────────────────────────
function initGlobalEvents() {
    // Close dropdowns when clicking outside
    document.addEventListener('click', function (e) {
        const batchBtn = document.getElementById('btn-batch-actions');
        const batchMenu = document.getElementById('batch-dropdown-menu');
        if (batchMenu && batchBtn && !batchBtn.contains(e.target) && !batchMenu.contains(e.target)) {
            batchMenu.classList.remove('show');
        }
    });

    // Close modals on Escape key
    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') {
            closeAllModals();
        }
    });

    // Handle visibility changes
    document.addEventListener('visibilitychange', function () {
        if (document.hidden) {
            if (updateInterval) clearInterval(updateInterval);
        } else {
            requestStatus();
            updateInterval = setInterval(requestStatus, 3000);
        }
    });

    // Log modal download hook
    const downloadBtn = document.getElementById('download-log-btn');
    if (downloadBtn) {
        downloadBtn.onclick = function () {
            if (currentViewingProcess) downloadLogs(currentViewingProcess);
        };
    }
}

function closeAllModals() {
    closeBotModal();
    closeConsoleModal();
    closeLogModal();
    closeCronModal();
    closeSettingsModal();
    closeBackupModal();
    closeVersions();
}

// ── System Resource Bar ─────────────────────────────────────────
function updateSystemBar(sys) {
    const cpuVal = Math.round(sys.cpu_percent || 0);
    const cpuBar = document.getElementById('sys-cpu-bar');
    const cpuText = document.getElementById('sys-cpu-val');
    if (cpuBar) {
        cpuBar.style.width = `${Math.min(100, cpuVal)}%`;
        cpuBar.style.backgroundColor = cpuVal > 85 ? '#ef4444' : (cpuVal > 65 ? '#f59e0b' : '#6366f1');
    }
    if (cpuText) cpuText.textContent = `${cpuVal}%`;

    const ramPercent = Math.round(sys.ram_percent || 0);
    const ramBar = document.getElementById('sys-ram-bar');
    const ramText = document.getElementById('sys-ram-val');
    if (ramBar) {
        ramBar.style.width = `${Math.min(100, ramPercent)}%`;
        ramBar.style.backgroundColor = ramPercent > 85 ? '#ef4444' : (ramPercent > 70 ? '#f59e0b' : '#3b82f6');
    }
    if (ramText) ramText.textContent = `${sys.ram_used_mb} / ${sys.ram_total_mb} MB (${ramPercent}%)`;

    const diskPercent = Math.round(sys.disk_percent || 0);
    const diskBar = document.getElementById('sys-disk-bar');
    const diskText = document.getElementById('sys-disk-val');
    if (diskBar) {
        diskBar.style.width = `${Math.min(100, diskPercent)}%`;
        diskBar.style.backgroundColor = diskPercent > 90 ? '#ef4444' : '#06b6d4';
    }
    if (diskText) diskText.textContent = `${sys.disk_used_gb} / ${sys.disk_total_gb} GB (${diskPercent}%)`;

    const uptimeEl = document.getElementById('sys-uptime');
    if (uptimeEl && sys.uptime) uptimeEl.textContent = `⏱️ Up: ${sys.uptime}`;

    const pyEl = document.getElementById('sys-python');
    if (pyEl && sys.python_version) pyEl.textContent = `🐍 Python ${sys.python_version}`;
}

// ── Bot Dashboard Rendering & Filtering ─────────────────────────
function handleSearchFilter() {
    const input = document.getElementById('bot-search-input');
    currentSearchQuery = (input ? input.value : '').toLowerCase().trim();

    const clearBtn = document.getElementById('clear-search-btn');
    if (clearBtn) clearBtn.style.display = currentSearchQuery ? 'inline-block' : 'none';

    const sortSelect = document.getElementById('sort-select');
    if (sortSelect) currentSort = sortSelect.value;

    renderBotDashboard();
}

function clearSearch() {
    const input = document.getElementById('bot-search-input');
    if (input) {
        input.value = '';
        handleSearchFilter();
    }
}

function setFilter(filter) {
    currentFilter = filter;
    document.querySelectorAll('.filter-chip').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-filter') === filter);
    });
    renderBotDashboard();
}

function renderBotDashboard() {
    const botGrid = document.getElementById('bot-grid');
    if (!botGrid) return;

    let online = 0, offline = 0, paused = 0, fatal = 0;
    allProcesses.forEach(p => {
        const isRunning = p.status === 'RUNNING';
        const isPaused = Boolean(p.paused);
        const isAutoPaused = Boolean(p.auto_paused);

        if (isFailedState(p)) fatal++;
        else if (isPaused) paused++;
        else if (isRunning) online++;
        else offline++;
    });

    const setEl = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
    setEl('chip-count-all', allProcesses.length);
    setEl('chip-count-online', online);
    setEl('chip-count-offline', offline);
    setEl('chip-count-paused', paused);
    setEl('chip-count-fatal', fatal);
    setEl('bot-count-badge', `${allProcesses.length} Bot${allProcesses.length !== 1 ? 's' : ''}`);

    let filtered = allProcesses.filter(p => {
        const isRunning = p.status === 'RUNNING';
        const isPaused = Boolean(p.paused);
        const isAutoPaused = Boolean(p.auto_paused);
        const isFatal = isFailedState(p);

        if (currentFilter === 'online' && (!isRunning || isPaused || isAutoPaused)) return false;
        if (currentFilter === 'offline' && (isRunning || isPaused || isFatal)) return false;
        if (currentFilter === 'paused' && !isPaused) return false;
        if (currentFilter === 'fatal' && !isFatal) return false;

        if (currentSearchQuery) {
            const str = `${p.name} ${p.slot || ''} ${p.git_url || ''} ${p.run_command || ''}`.toLowerCase();
            if (!str.includes(currentSearchQuery)) return false;
        }
        return true;
    });

    // Sorting
    filtered.sort((a, b) => {
        if (currentSort === 'name') return a.name.localeCompare(b.name);
        if (currentSort === 'status') return a.status.localeCompare(b.status);
        if (currentSort === 'memory') return (b.memory_mb || 0) - (a.memory_mb || 0);
        if (currentSort === 'uptime') return (b.uptime || '').localeCompare(a.uptime || '');
        // default: slot
        const numA = parseInt((a.slot || '').replace(/\D/g, '') || 999);
        const numB = parseInt((b.slot || '').replace(/\D/g, '') || 999);
        return numA - numB;
    });

    if (filtered.length === 0) {
        if (allProcesses.length === 0) {
            renderEmptyState();
        } else {
            botGrid.innerHTML = `
                <div class="empty-state" style="grid-column: 1 / -1; text-align: center; padding: 48px; background: #111723; border: 1px dashed #222d3f; border-radius: 14px;">
                    <p style="color: #94a3b8; font-size: 15px;">No bots match the selected filter or search query.</p>
                    <button class="btn btn-secondary btn-sm" style="margin-top: 12px;" onclick="clearSearch(); setFilter('all');">Reset Filters</button>
                </div>
            `;
        }
        return;
    }

    botGrid.innerHTML = '';
    filtered.forEach(p => {
        botGrid.appendChild(createBotCard(p));
    });
}

function renderEmptyState() {
    const botGrid = document.getElementById('bot-grid');
    if (!botGrid) return;
    botGrid.innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1; text-align: center; padding: 60px 24px; background: #111723; border: 1px dashed #222d3f; border-radius: 14px;">
            <div style="font-size: 40px; margin-bottom: 12px;">🤖</div>
            <h3 style="color: #f1f5f9; margin-bottom: 8px; font-size: 18px;">No Bots Configured Yet</h3>
            <p style="color: #94a3b8; font-size: 14px; max-width: 480px; margin: 0 auto 20px;">
                Deploy Telegram bots, Discord bots, or background scripts with automatic restart, process isolation, and live monitoring.
            </p>
            <button class="btn btn-primary" onclick="openAddBotModal()">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
                Deploy First Bot
            </button>
        </div>
    `;
}

function createBotCard(p) {
    const isRunning = p.status === 'RUNNING';
    const isPaused = Boolean(p.paused);
    const isAutoPaused = Boolean(p.auto_paused);
    const isFatal = isFailedState(p);
    const isInstalling = p.status === 'INSTALLING';

    let statusClass, statusLabel;
    if (isInstalling) {
        statusClass = 'status-paused';
        statusLabel = 'Installing…';
    } else if (isFatal) {
        statusClass = 'status-fatal';
        statusLabel = p.status === 'SETUP_FAILED' ? 'Setup failed' : (isAutoPaused ? 'Crashing' : (p.status || 'Failed'));
    } else if (isPaused) {
        statusClass = 'status-paused';
        statusLabel = 'Paused';
    } else if (isRunning) {
        statusClass = 'status-online';
        statusLabel = 'Online';
    } else {
        statusClass = 'status-offline';
        statusLabel = 'Stopped';
    }

    const card = document.createElement('div');
    card.className = 'bot-card' + (isFatal ? ' card-fatal' : '');

    const gitShort = p.git_info && p.git_info.commit_hash ?
        `<span class="git-badge">#${escapeHtml(p.git_info.commit_hash)}</span> ${p.git_info.commit_message ? escapeHtml(p.git_info.commit_message.slice(0, 32)) + '...' : ''}` :
        (p.branch ? `Branch: ${escapeHtml(p.branch)}` : 'Git Linked');

    const displayName = escapeHtml(p.name.replace(/_/g, ' '));
    const slotTag = p.slot ? `<span class="bot-slot-tag">${escapeHtml(p.slot)}</span>` : '';
    const runtimeBadge = p.runtime === 'go'
        ? `<span class="bot-slot-tag" style="background: rgba(0, 173, 216, 0.15); color: #22d3ee; border-color: rgba(0, 173, 216, 0.3);">🐹 Go ${escapeHtml(p.runtime_version || p.go_version || '1.24')}</span>`
        : p.runtime === 'node'
        ? `<span class="bot-slot-tag" style="background: rgba(34, 197, 94, 0.15); color: #4ade80; border-color: rgba(34, 197, 94, 0.3);">🟩 Node ${escapeHtml(p.runtime_version || p.node_version || '22')}</span>`
        : `<span class="bot-slot-tag" style="background: rgba(56, 189, 248, 0.15); color: #38bdf8; border-color: rgba(56, 189, 248, 0.3);">🐍 Python ${escapeHtml(p.python_version || p.runtime_version || '3.10')}</span>`;

    let primaryControls = '';
    if (isInstalling) {
        primaryControls = `
            <div class="info-value mono" style="grid-column: span 3; text-align:center; opacity:.8;">
                ⏳ ${escapeHtml(p.setup_message || 'Cloning and installing dependencies…')}
            </div>
        `;
    } else if (isAutoPaused || isFatal) {
        primaryControls = `
            <button onclick="clearFailure('${p.name}')" class="action-btn btn-restart" style="grid-column: span 3;">
                🔄 ${p.status === 'SETUP_FAILED' ? 'Retry Setup' : 'Reset Failure &amp; Restart'}
            </button>
            ${p.setup_message ? `<div class="info-value mono" style="grid-column: span 3; font-size:11px; opacity:.75; word-break:break-word;">${escapeHtml(p.setup_message.slice(-220))}</div>` : ''}
        `;
    } else {
        primaryControls = `
            <button onclick="toggleBot('${p.name}', '${p.status}')" class="action-btn ${isRunning ? 'btn-stop' : 'btn-start'}">
                ${isRunning ? '⏹ Stop' : '▶ Start'}
            </button>
            <button onclick="restartBot('${p.name}')" class="action-btn btn-restart" ${!isRunning ? 'disabled' : ''}>
                🔄 Restart
            </button>
            <button onclick="${isPaused ? `resumeBot('${p.name}')` : `pauseBot('${p.name}')`}" class="action-btn" ${!isRunning ? 'disabled' : ''}>
                ${isPaused ? '▶ Resume' : '⏸ Pause'}
            </button>
        `;
    }

    card.innerHTML = `
        <div>
            <div class="bot-header">
                <div class="bot-title-group">
                    <h2>${displayName}</h2>
                    ${slotTag}
                    ${runtimeBadge}
                </div>
                <div class="bot-status-pill ${statusClass}">
                    <span class="status-dot"></span>
                    ${statusLabel}
                </div>
            </div>

            <div class="spark-row" title="RAM over the last ~15 min">
                <span>RAM</span>
                ${sparkline(p.hist_mem, '#38bdf8')}
                <span class="restart-badge ${p.restarts > 2 ? 'warn' : ''}" title="Times this bot restarted since dashboard started">↻ ${p.restarts || 0}</span>
            </div>

            <div class="bot-info-grid">
                <div class="info-item">
                    <span class="info-label">PID</span>
                    <span class="info-value mono">${p.pid || '—'}</span>
                </div>
                <div class="info-item">
                    <span class="info-label">UPTIME</span>
                    <span class="info-value mono">${p.uptime || '0:00:00'}</span>
                </div>
                <div class="info-item">
                    <span class="info-label">RAM USAGE</span>
                    <span class="info-value mono">${p.memory_mb ? p.memory_mb + ' MB' : '0 MB'}</span>
                </div>
                <div class="info-item">
                    <span class="info-label">CPU LOAD</span>
                    <span class="info-value mono">${p.cpu_percent ? p.cpu_percent + '%' : '0%'}</span>
                </div>
                <div class="info-git-row">
                    <span>📦</span>
                    <span>${gitShort}</span>
                </div>
            </div>
        </div>

        <div>
            <div class="bot-actions-primary">
                ${primaryControls}
            </div>

            <div class="bot-actions-secondary">
                <button class="sub-btn" onclick="viewLogs('${p.name}')" title="View Recent Logs">📄 Logs</button>
                <button class="sub-btn" onclick="openBotConsole('${p.name}')" title="Terminal Console">💻 Console</button>
                <button class="sub-btn" onclick="gitPullBot('${p.name}')" title="Pull latest Git commit & reload">⬇ Pull</button>
                <button class="sub-btn" onclick="openVersions('${p.name}')" title="Commit history, rollback, webhook">⏪ Versions</button>
                <button class="sub-btn" onclick="cloneBot('${p.slot || p.name}')" title="Copy this bot's settings into a new bot">⧉ Clone</button>
                <button class="sub-btn" onclick="openEditBotModal('${p.slot || p.name}')" title="Edit Configuration">✏️ Edit</button>
                <button class="sub-btn sub-btn-danger" onclick="deleteBot('${p.slot || p.name}', '${p.name}')" title="Delete Bot Cluster">🗑</button>
            </div>
        </div>
    `;

    return card;
}

// ── Bot Actions ─────────────────────────────────────────────────
function toggleBot(processName, currentStatus) {
    const action = currentStatus === 'RUNNING' ? 'stop' : 'start';
    const doneWord = action === 'start' ? 'started' : 'stopped';
    showToast(`${action === 'start' ? 'Starting' : 'Stopping'} ${processName}...`, 'info');

    fetch(`/supervisor/${action}/${encodeURIComponent(processName)}`, { method: 'POST' })
        .then(r => r.json())
        .then(data => {
            if (data.status === 'success') {
                showToast(data.message || `Successfully ${doneWord} ${processName}!`, 'success');
                setTimeout(requestStatus, 800);
            } else {
                showToast(`Error: ${data.message}`, 'error');
            }
        })
        .catch(err => showToast(`Network error: ${err.message}`, 'error'));
}

function restartBot(processName) {
    showToast(`Restarting ${processName}...`, 'info');
    fetch(`/supervisor/restart/${encodeURIComponent(processName)}`, { method: 'POST' })
        .then(r => r.json())
        .then(data => {
            if (data.status === 'success') {
                showToast(`Successfully restarted ${processName}!`, 'success');
                setTimeout(requestStatus, 1500);
            } else {
                showToast(`Error: ${data.message}`, 'error');
            }
        })
        .catch(err => showToast(`Failed to restart: ${err.message}`, 'error'));
}

function pauseBot(processName) {
    showToast(`Pausing ${processName}...`, 'info');
    fetch(`/supervisor/pause/${encodeURIComponent(processName)}`, { method: 'POST' })
        .then(r => r.json())
        .then(data => {
            if (data.status === 'success') {
                showToast(`Paused ${processName}`, 'success');
                setTimeout(requestStatus, 800);
            } else {
                showToast(`Error: ${data.message}`, 'error');
            }
        });
}

function resumeBot(processName) {
    showToast(`Resuming ${processName}...`, 'info');
    fetch(`/supervisor/resume/${encodeURIComponent(processName)}`, { method: 'POST' })
        .then(r => r.json())
        .then(data => {
            if (data.status === 'success') {
                showToast(`Resumed ${processName}`, 'success');
                setTimeout(requestStatus, 800);
            } else {
                showToast(`Error: ${data.message}`, 'error');
            }
        });
}

function clearFailure(processName) {
    showToast(`Resetting failure state for ${processName}...`, 'info');
    fetch(`/supervisor/clear_failure/${encodeURIComponent(processName)}`, { method: 'POST' })
        .then(r => r.json())
        .then(data => {
            if (data.status === 'success') {
                showToast(`Cleared failures. Starting ${processName}...`, 'success');
                setTimeout(requestStatus, 1500);
            } else {
                showToast(`Error: ${data.message}`, 'error');
            }
        });
}

function gitPullBot(processName) {
    showToast(`Pulling latest Git commits for ${processName}...`, 'info');
    fetch(`/api/bots/pull/${encodeURIComponent(processName)}`, { method: 'POST' })
        .then(r => r.json())
        .then(data => {
            if (data.status === 'success') {
                showToast(`Git pull complete! ${data.git_output || ''}`, 'success');
                setTimeout(requestStatus, 1500);
            } else {
                showToast(`Git pull failed: ${data.message}`, 'error');
            }
        })
        .catch(err => showToast(`Error: ${err.message}`, 'error'));
}

// ── Batch Actions ───────────────────────────────────────────────
function toggleBatchDropdown() {
    const menu = document.getElementById('batch-dropdown-menu');
    if (menu) menu.classList.toggle('show');
}

function executeBatchAction(action) {
    toggleBatchDropdown();
    const actionNames = { start_all: 'Start All', stop_all: 'Stop All', restart_all: 'Restart All' };
    if (!confirm(`Are you sure you want to ${actionNames[action]}?`)) return;

    showToast(`Executing ${actionNames[action]} on all bots...`, 'info');
    fetch(`/supervisor/batch/${action}`, { method: 'POST' })
        .then(r => r.json())
        .then(data => {
            if (data.status === 'success') {
                showToast(data.message, 'success');
                setTimeout(requestStatus, 1500);
            } else {
                showToast(`Batch error: ${data.message}`, 'error');
            }
        })
        .catch(err => showToast(`Error: ${err.message}`, 'error'));
}

// ── Add / Edit Bot Modal ────────────────────────────────────────
function handleRuntimeChange(resetCmd = true) {
    const runtimeEl = document.getElementById('form-runtime');
    const runtime = runtimeEl ? runtimeEl.value : 'python';
    const pyGroup = document.getElementById('group-python-ver');
    const nodeGroup = document.getElementById('group-node-ver');
    const goGroup = document.getElementById('group-go-ver');
    const cmdInput = document.getElementById('form-run-cmd');
    const datalist = document.getElementById('cmd-presets');

    const cfg = {
        python: { def: 'bot.py', presets: ['bot.py', 'main.py', 'app.py', 'start.sh'] },
        node:   { def: 'index.js', presets: ['index.js', 'bot.js', 'npm start', 'npm run dev', 'start.sh'] },
        go:     { def: '.', presets: ['.', 'main.go', './cmd/bot', 'go run .', 'start.sh'] },
    };
    const c = cfg[runtime] || cfg.python;

    if (pyGroup) pyGroup.style.display = runtime === 'python' ? 'flex' : 'none';
    if (nodeGroup) nodeGroup.style.display = runtime === 'node' ? 'flex' : 'none';
    if (goGroup) goGroup.style.display = runtime === 'go' ? 'flex' : 'none';
    if (datalist) datalist.innerHTML = c.presets.map(v => `<option value="${v}">`).join('');
    if (cmdInput) {
        cmdInput.placeholder = c.def;
        const defaults = Object.values(cfg).map(x => x.def);
        if (resetCmd && (!cmdInput.value || defaults.includes(cmdInput.value))) {
            cmdInput.value = c.def;
        }
    }
}

function openAddBotModal() {
    document.getElementById('bot-modal-title').textContent = 'Add New Bot Cluster';
    document.getElementById('bot-modal-desc').textContent = 'Configure git repository, entry script, and environment variables.';
    document.getElementById('bot-modal-icon').textContent = '🤖';
    document.getElementById('btn-save-bot').textContent = 'Save & Deploy';
    document.getElementById('form-edit-slot').value = '';
    document.getElementById('form-bot-name').value = '';
    document.getElementById('form-slot').value = '';
    document.getElementById('form-git-url').value = '';
    document.getElementById('form-branch').value = 'main';
    document.getElementById('form-run-cmd').value = 'bot.py';
    document.getElementById('form-cron').value = '';
    document.getElementById('form-auto-start').checked = true;

    if (document.getElementById('form-runtime')) document.getElementById('form-runtime').value = 'python';
    if (document.getElementById('form-py-ver')) document.getElementById('form-py-ver').value = '3.10';
    if (document.getElementById('form-node-ver')) document.getElementById('form-node-ver').value = '22';
    if (document.getElementById('form-go-ver')) document.getElementById('form-go-ver').value = '1.24';
    handleRuntimeChange(false);

    const envContainer = document.getElementById('env-rows-container');
    envContainer.innerHTML = '';
    // Preload an empty row
    addEnvRow();

    document.getElementById('bot-modal').style.display = 'block';
}

function openEditBotModal(slot) {
    showToast(`Loading configuration for ${slot}...`, 'info');
    fetch(`/api/bots/${encodeURIComponent(slot)}`)
        .then(r => r.json())
        .then(data => {
            if (data.status !== 'success') {
                showToast(`Failed to load bot config: ${data.message}`, 'error');
                return;
            }
            const b = data.bot;
            document.getElementById('bot-modal-title').textContent = `Edit Bot: ${b.bot_name} (${b.slot})`;
            document.getElementById('bot-modal-desc').textContent = 'Update repository, commands, or environment variables.';
            document.getElementById('bot-modal-icon').textContent = '✏️';
            document.getElementById('btn-save-bot').textContent = 'Update & Reload';

            document.getElementById('form-edit-slot').value = b.slot;
            document.getElementById('form-bot-name').value = b.bot_name;
            document.getElementById('form-slot').value = b.slot;
            document.getElementById('form-slot').disabled = true;
            document.getElementById('form-git-url').value = b.git_url || '';
            document.getElementById('form-branch').value = b.branch || 'main';
            document.getElementById('form-run-cmd').value = b.run_command || 'bot.py';
            document.getElementById('form-cron').value = b.cron || '';

            const isGo = b.runtime === 'go' || Boolean(b.go_version);
            const isNode = !isGo && (b.runtime === 'node' || (b.python_version && String(b.python_version).toLowerCase().startsWith('node')) || Boolean(b.node_version));
            if (document.getElementById('form-runtime')) document.getElementById('form-runtime').value = isGo ? 'go' : isNode ? 'node' : 'python';
            if (isGo && document.getElementById('form-go-ver')) {
                document.getElementById('form-go-ver').value = b.go_version || b.runtime_version || '1.24';
            } else if (isNode && document.getElementById('form-node-ver')) {
                document.getElementById('form-node-ver').value = b.node_version || b.runtime_version || '22';
            } else if (document.getElementById('form-py-ver')) {
                document.getElementById('form-py-ver').value = b.python_version || b.runtime_version || '3.10';
            }
            handleRuntimeChange(false);

            const envContainer = document.getElementById('env-rows-container');
            envContainer.innerHTML = '';
            const envObj = b.env || {};
            const keys = Object.keys(envObj);
            if (keys.length > 0) {
                keys.forEach(k => addEnvRow(k, envObj[k]));
            } else {
                addEnvRow();
            }

            document.getElementById('bot-modal').style.display = 'block';
        })
        .catch(err => showToast(`Error: ${err.message}`, 'error'));
}

function closeBotModal() {
    const modal = document.getElementById('bot-modal');
    if (modal) modal.style.display = 'none';
    const slotInput = document.getElementById('form-slot');
    if (slotInput) slotInput.disabled = false;
}

const SENSITIVE_KEY = /(token|secret|pass|key|hash|session|auth|dsn|uri|url.*(mongo|redis|postgres))/i;

function addEnvRow(key = '', val = '') {
    const container = document.getElementById('env-rows-container');
    if (!container) return;

    const row = document.createElement('div');
    row.className = 'env-row';
    row.innerHTML = `
        <input type="text" class="env-key" placeholder="KEY (e.g. BOT_TOKEN)" value="${escapeHtml(key)}">
        <input type="${SENSITIVE_KEY.test(key) ? 'password' : 'text'}" class="env-val" placeholder="VALUE" value="${escapeHtml(val)}" autocomplete="off">
        <button type="button" class="env-eye" title="Show / hide value">👁</button>
        <button type="button" class="btn-del-env" onclick="this.parentElement.remove()" title="Remove variable">&times;</button>
    `;
    const keyEl = row.querySelector('.env-key');
    const valEl = row.querySelector('.env-val');
    // secrets (tokens, passwords, API keys) are hidden by default; auto-detected from the key name
    keyEl.addEventListener('input', () => {
        if (SENSITIVE_KEY.test(keyEl.value) && valEl.type === 'text' && !valEl.dataset.touched) valEl.type = 'password';
    });
    row.querySelector('.env-eye').addEventListener('click', () => {
        valEl.dataset.touched = '1';
        valEl.type = valEl.type === 'password' ? 'text' : 'password';
    });
    container.appendChild(row);
}

function handleBotFormSubmit(e) {
    e.preventDefault();

    const editSlot = document.getElementById('form-edit-slot').value;
    const botName = document.getElementById('form-bot-name').value.trim();
    const slot = document.getElementById('form-slot').value.trim();
    const gitUrl = document.getElementById('form-git-url').value.trim();
    const branch = document.getElementById('form-branch').value.trim() || 'main';
    const runCmd = document.getElementById('form-run-cmd').value.trim() || 'bot.py';
    const runtime = document.getElementById('form-runtime') ? document.getElementById('form-runtime').value : 'python';
    const pyVer = document.getElementById('form-py-ver') ? document.getElementById('form-py-ver').value : '3.10';
    const nodeVer = document.getElementById('form-node-ver') ? document.getElementById('form-node-ver').value : '22';
    const goVer = document.getElementById('form-go-ver') ? document.getElementById('form-go-ver').value : '1.24';
    const cron = document.getElementById('form-cron').value.trim() || null;
    const autoStart = document.getElementById('form-auto-start').checked;

    const env = {};
    document.querySelectorAll('#env-rows-container .env-row').forEach(row => {
        const k = row.querySelector('.env-key').value.trim();
        const v = row.querySelector('.env-val').value.trim();
        if (k) env[k] = v;
    });

    const payload = {
        slot: slot || undefined,
        bot_name: botName,
        git_url: gitUrl,
        branch: branch,
        run_command: runCmd,
        runtime: runtime,
        runtime_version: runtime === 'go' ? goVer : runtime === 'node' ? nodeVer : pyVer,
        python_version: runtime === 'python' ? pyVer : null,
        node_version: runtime === 'node' ? nodeVer : null,
        go_version: runtime === 'go' ? goVer : null,
        cron: cron,
        env: env,
        auto_start: autoStart
    };

    const isEdit = Boolean(editSlot);
    const endpoint = isEdit ? `/api/bots/update/${encodeURIComponent(editSlot)}` : '/api/bots/add';

    showToast(isEdit ? `Updating ${botName}...` : `Deploying ${botName}...`, 'info');

    fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
    })
        .then(r => r.json())
        .then(data => {
            if (data.status === 'success') {
                showToast(data.message, 'success');
                closeBotModal();
                setTimeout(requestStatus, 1200);
            } else {
                showToast(`Failed: ${data.message}`, 'error');
            }
        })
        .catch(err => showToast(`Error saving bot: ${err.message}`, 'error'));
}

function cloneBot(slot) {
    fetch(`/api/bots/${encodeURIComponent(slot)}`)
        .then(r => r.json())
        .then(data => {
            if (data.status !== 'success') { showToast(`Cannot clone: ${data.message}`, 'error'); return; }
            const b = data.bot;
            openAddBotModal();
            document.getElementById('bot-modal-title').textContent = `Clone of ${b.bot_name}`;
            document.getElementById('form-bot-name').value = `${b.bot_name}_copy`;
            document.getElementById('form-git-url').value = b.git_url || '';
            document.getElementById('form-branch').value = b.branch || 'main';
            document.getElementById('form-run-cmd').value = b.run_command || 'bot.py';
            document.getElementById('form-cron').value = b.cron || '';

            const isGo = b.runtime === 'go' || Boolean(b.go_version);
            const isNode = !isGo && (b.runtime === 'node' || (b.python_version && String(b.python_version).toLowerCase().startsWith('node')) || Boolean(b.node_version));
            if (document.getElementById('form-runtime')) document.getElementById('form-runtime').value = isGo ? 'go' : isNode ? 'node' : 'python';
            if (isGo && document.getElementById('form-go-ver')) {
                document.getElementById('form-go-ver').value = b.go_version || b.runtime_version || '1.24';
            } else if (isNode && document.getElementById('form-node-ver')) {
                document.getElementById('form-node-ver').value = b.node_version || b.runtime_version || '22';
            } else if (document.getElementById('form-py-ver')) {
                document.getElementById('form-py-ver').value = b.python_version || b.runtime_version || '3.10';
            }
            handleRuntimeChange(false);

            const envContainer = document.getElementById('env-rows-container');
            envContainer.innerHTML = '';
            const keys = Object.keys(b.env || {});
            (keys.length ? keys : ['']).forEach(k => addEnvRow(k, (b.env || {})[k] || ''));
            showToast('Change the name and secrets (e.g. a different BOT_TOKEN), then Save.', 'info');
        })
        .catch(err => showToast(`Error: ${err.message}`, 'error'));
}

// ── Versions (history / rollback / webhook) ─────────────────────
let currentVersionsBot = null;

function openVersions(name) {
    currentVersionsBot = name;
    document.getElementById('versions-title').textContent = `Versions: ${name}`;
    const list = document.getElementById('versions-list');
    list.textContent = 'Loading…';
    document.getElementById('versions-modal').style.display = 'block';

    fetch(`/api/bots/webhook/${encodeURIComponent(name)}`)
        .then(r => r.json())
        .then(d => { document.getElementById('versions-webhook').value = d.path ? location.origin + d.path : ''; })
        .catch(() => {});

    fetch(`/api/bots/commits/${encodeURIComponent(name)}`)
        .then(r => r.json())
        .then(data => {
            if (data.status !== 'success') { list.textContent = data.message || 'Failed to load'; return; }
            list.innerHTML = '';
            data.commits.forEach(c => {
                const row = document.createElement('div');
                row.className = 'version-row' + (c.current ? ' current' : '');
                row.innerHTML = `
                    <div class="v-main">
                        <div class="v-subject"><span class="git-badge">#${escapeHtml(c.short)}</span> ${escapeHtml(c.subject)}</div>
                        <div class="v-sub">${escapeHtml(c.author)} · ${escapeHtml(c.when)}${c.current ? ' · running now' : ''}</div>
                    </div>
                    ${c.current ? '' : `<button class="btn btn-sm btn-secondary">⏪ Roll back</button>`}`;
                const btn = row.querySelector('button');
                if (btn) btn.onclick = () => rollbackTo(c.hash, c.short);
                list.appendChild(row);
            });
            if (!data.commits.length) list.textContent = 'No commits found.';
        })
        .catch(err => { list.textContent = `Error: ${err.message}`; });
}

function closeVersions() {
    const m = document.getElementById('versions-modal');
    if (m) m.style.display = 'none';
}

function copyWebhook() {
    const el = document.getElementById('versions-webhook');
    el.select();
    (navigator.clipboard ? navigator.clipboard.writeText(el.value) : Promise.resolve(document.execCommand('copy')))
        .then(() => showToast('Webhook URL copied. Add it in GitHub → Settings → Webhooks (push event).', 'success'));
}

function rollbackTo(hash, short) {
    if (!confirm(`Roll ${currentVersionsBot} back to #${short}?\nThe bot restarts on that version.`)) return;
    fetch(`/api/bots/rollback/${encodeURIComponent(currentVersionsBot)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ commit: hash })
    })
        .then(r => r.json())
        .then(d => {
            showToast(d.message, d.status === 'success' ? 'success' : 'error');
            if (d.status === 'success') { closeVersions(); setTimeout(requestStatus, 1000); }
        })
        .catch(err => showToast(`Error: ${err.message}`, 'error'));
}

function deleteBot(slot, botName) {
    if (!confirm(`Are you sure you want to delete bot "${botName}" (${slot})?\nThis removes its supervisor configuration.`)) return;

    const cleanFiles = confirm("Would you also like to delete the cloned repository directory and virtual environment to free up disk space?");

    showToast(`Deleting ${botName}...`, 'info');
    fetch(`/api/bots/delete/${encodeURIComponent(slot)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clean_files: cleanFiles })
    })
        .then(r => r.json())
        .then(data => {
            if (data.status === 'success') {
                showToast(data.message, 'success');
                setTimeout(requestStatus, 800);
            } else {
                showToast(`Error: ${data.message}`, 'error');
            }
        })
        .catch(err => showToast(`Error: ${err.message}`, 'error'));
}

// ── Bot Terminal / Console ──────────────────────────────────────
function openBotConsole(processName) {
    currentConsoleProcess = processName;
    document.getElementById('console-modal-title').textContent = `Terminal Console: ${processName}`;
    document.getElementById('console-modal-desc').textContent = `Executing commands inside bot directory.`;
    document.getElementById('console-output').textContent = `Connected to bot environment: ${processName}\nReady. Select a preset or type a command below...\n`;
    document.getElementById('console-modal').style.display = 'block';
    document.getElementById('console-input').focus();
}

function closeConsoleModal() {
    const modal = document.getElementById('console-modal');
    if (modal) modal.style.display = 'none';
    currentConsoleProcess = null;
}

function runPresetCommand(cmd) {
    document.getElementById('console-input').value = cmd;
    handleConsoleSubmit(new Event('submit'));
}

function handleConsoleSubmit(e) {
    if (e && e.preventDefault) e.preventDefault();
    if (!currentConsoleProcess) return;

    const input = document.getElementById('console-input');
    const cmd = input.value.trim();
    if (!cmd) return;

    const screen = document.getElementById('console-output');
    screen.textContent += `\n$ ${cmd}\nRunning...`;
    screen.scrollTop = screen.scrollHeight;
    input.value = '';

    fetch(`/api/bots/exec/${encodeURIComponent(currentConsoleProcess)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command: cmd })
    })
        .then(r => r.json())
        .then(data => {
            if (data.status === 'success') {
                const out = (data.stdout || '') + (data.stderr ? `\n[STDERR]\n${data.stderr}` : '');
                screen.textContent += `\n${out || '(No output produced)'}\n[Exit code: ${data.exit_code}]\n`;
            } else {
                screen.textContent += `\n[Error]: ${data.message}\n`;
            }
            screen.scrollTop = screen.scrollHeight;
        })
        .catch(err => {
            screen.textContent += `\n[Network Error]: ${err.message}\n`;
            screen.scrollTop = screen.scrollHeight;
        });
}

// ── Log Modal ───────────────────────────────────────────────────
function viewLogs(processName) {
    currentViewingProcess = processName;
    const modal = document.getElementById('log-modal');
    const title = document.getElementById('log-modal-title');
    const content = document.getElementById('log-content');

    title.textContent = `Logs: ${processName}`;
    content.textContent = 'Fetching logs from server...';
    modal.style.display = 'block';

    refreshCurrentLogs();
}

function refreshCurrentLogs() {
    if (!currentViewingProcess) return;
    const content = document.getElementById('log-content');

    fetch(`/supervisor/log/${encodeURIComponent(currentViewingProcess)}`)
        .then(r => {
            if (r.status === 401) { window.location.href = '/login'; return null; }
            if (r.status === 404) return 'No logs recorded yet for this process.';
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            return r.text();
        })
        .then(text => {
            if (text !== null) {
                content.textContent = text || 'Log file is currently empty.';
                content.scrollTop = content.scrollHeight;
            }
        })
        .catch(err => {
            content.textContent = `Failed to load logs: ${err.message}`;
        });
}

function closeLogModal() {
    const modal = document.getElementById('log-modal');
    if (modal) modal.style.display = 'none';
    currentViewingProcess = null;
}

function downloadLogs(processName) {
    fetch(`/supervisor/log/${encodeURIComponent(processName)}`)
        .then(r => r.blob())
        .then(blob => {
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.style.display = 'none';
            a.href = url;
            a.download = `${processName}_log.txt`;
            document.body.appendChild(a);
            a.click();
            window.URL.revokeObjectURL(url);
            document.body.removeChild(a);
            showToast(`Downloaded logs for ${processName}`, 'success');
        })
        .catch(err => showToast(`Download failed: ${err.message}`, 'error'));
}

// ── Settings & Telegram Alerts Modal ────────────────────────────
function openSettingsModal() {
    fetch('/api/settings')
        .then(r => r.json())
        .then(data => {
            if (data.status === 'success') {
                const s = data.settings;
                document.getElementById('set-username').value = s.admin_username || '';
                document.getElementById('set-password').value = '';
                document.getElementById('set-app-url').value = s.app_url || '';
                document.getElementById('set-ping-interval').value = s.ping_interval || 240;
                document.getElementById('set-auto-pull').value = s.auto_pull_minutes || 0;
                document.getElementById('set-telegram-chat').value = s.telegram_chat_id || '';
                document.getElementById('set-telegram-token').value = s.telegram_token_configured ? '••••••••••••' : '';
                document.getElementById('settings-modal').style.display = 'block';
            }
        })
        .catch(() => {
            document.getElementById('settings-modal').style.display = 'block';
        });
}

function closeSettingsModal() {
    const modal = document.getElementById('settings-modal');
    if (modal) modal.style.display = 'none';
}

function handleSettingsSubmit(e) {
    e.preventDefault();
    const payload = {
        admin_username: document.getElementById('set-username').value.trim() || undefined,
        admin_password: document.getElementById('set-password').value.trim() || undefined,
        app_url: document.getElementById('set-app-url').value.trim(),
        ping_interval: parseInt(document.getElementById('set-ping-interval').value, 10) || 240,
        auto_pull_minutes: parseInt(document.getElementById('set-auto-pull').value, 10) || 0,
        telegram_chat_id: document.getElementById('set-telegram-chat').value.trim()
    };

    const tokenInput = document.getElementById('set-telegram-token').value.trim();
    if (tokenInput && !tokenInput.includes('•••')) {
        payload.telegram_token = tokenInput;
    }

    showToast('Saving settings...', 'info');
    fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
    })
        .then(r => r.json())
        .then(data => {
            if (data.status === 'success') {
                showToast('Settings saved successfully!', 'success');
                closeSettingsModal();
            } else {
                showToast(`Error: ${data.message}`, 'error');
            }
        })
        .catch(err => showToast(`Failed: ${err.message}`, 'error'));
}

function testTelegramAlert() {
    showToast('Sending test message to Telegram...', 'info');
    fetch('/api/notifications/test', { method: 'POST' })
        .then(r => r.json())
        .then(data => {
            if (data.status === 'success') {
                showToast(data.message, 'success');
            } else {
                showToast(data.message, 'error');
            }
        })
        .catch(err => showToast(`Test failed: ${err.message}`, 'error'));
}

// ── Backup & Restore Modal ──────────────────────────────────────
function openBackupModal() {
    document.getElementById('backup-modal').style.display = 'block';
}

function closeBackupModal() {
    const modal = document.getElementById('backup-modal');
    if (modal) modal.style.display = 'none';
}

function handleImportFile(e) {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = function (evt) {
        try {
            const json = JSON.parse(evt.target.result);
            showToast('Importing clusters...', 'info');
            fetch('/api/config/import', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(json)
            })
                .then(r => r.json())
                .then(data => {
                    if (data.status === 'success') {
                        showToast(data.message || `Imported ${data.imported_count} bot cluster(s)`, data.imported_count ? 'success' : 'error');
                        closeBackupModal();
                        setTimeout(requestStatus, 1200);
                    } else {
                        showToast(`Import error: ${data.message}`, 'error');
                    }
                });
        } catch (err) {
            showToast('Invalid JSON file format.', 'error');
        }
    };
    reader.readAsText(file);
}

// ── Cron Schedule Modal ─────────────────────────────────────────
function openCronModal() {
    document.getElementById('cron-modal').style.display = 'block';
}

function closeCronModal() {
    const modal = document.getElementById('cron-modal');
    if (modal) modal.style.display = 'none';
}

function loadCronSetting() {
    fetch('/config/cron')
        .then(r => r.json())
        .then(data => {
            if (data && data.hours !== undefined) {
                const el = document.getElementById('cron-hours');
                if (el) el.value = data.hours;
            }
        })
        .catch(() => {});
}

function saveCron() {
    const hours = parseInt(document.getElementById('cron-hours').value, 10) || 0;
    fetch('/config/cron', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hours: hours })
    })
        .then(r => r.json())
        .then(data => {
            if (data && data.status === 'success') {
                closeCronModal();
                showToast(`Auto-restart schedule set to: ${hours === 0 ? 'Disabled' : hours + ' hour(s)'}`, 'success');
            } else {
                showToast('Failed to save cron schedule', 'error');
            }
        })
        .catch(() => showToast('Failed to save cron schedule', 'error'));
}

// ── Toast Notification Engine ───────────────────────────────────
function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;

    for (const el of container.querySelectorAll('.toast-msg')) {
        if (el.textContent === message) return;          // no duplicate stacking
    }
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.title = 'Click to dismiss';
    toast.style.cursor = 'pointer';
    toast.onclick = () => toast.remove();

    let icon = 'ℹ️';
    if (type === 'success') icon = '✅';
    if (type === 'error') icon = '⚠️';

    toast.innerHTML = `
        <span class="toast-icon">${icon}</span>
        <span class="toast-msg">${escapeHtml(message)}</span>
    `;

    container.appendChild(toast);

    setTimeout(() => {
        toast.style.opacity = '0';
        setTimeout(() => toast.remove(), 300);
    }, 4500);
}

function escapeHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}
