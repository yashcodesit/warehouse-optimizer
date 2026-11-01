/**
 * WarehouseOptimizer - Fullstack Controller
 * Theme: Crisp White with Vivid Red & Fresh Light Green Accents
 * Powered by C Algorithmic Engine (GCC)
 */

const API_BASE = ''; // Same origin (served by Node.js server)

// Global State
const state = {
    packages: [],
    locations: [],
    capacity: 15.0,
    knapsackResult: null,
    tspResult: null,
    distanceMatrix: [],
    activeTab: 'knapsack',
    hoveredChartIndex: -1,
    currentSort: 'id_asc',
    // Simulation state
    isSimulating: false,
    simStep: 0,
    simInterval: null,
    debounceTimer: null
};

// DOM helper
const $ = (id) => document.getElementById(id);

/* ==========================================================================
   Initialization
   ========================================================================== */
document.addEventListener('DOMContentLoaded', async () => {
    initEventListeners();
    await checkCEngineStatus();
    await loadPackages();
    await loadLocations();
    // Auto-run initial Knapsack & TSP with C engine
    await runKnapsackOptimization();
    await runTspOptimization();
});

function initEventListeners() {
    const globalCapInput = $('globalCapacityInput');
    const capSlider = $('capacitySlider');

    if (globalCapInput) {
        globalCapInput.addEventListener('change', (e) => {
            const val = parseFloat(e.target.value) || 15.0;
            syncCapacity(val);
            runKnapsackOptimization();
        });
    }

    // Canvas resizing / high-DPI support
    window.addEventListener('resize', () => {
        renderInventoryChart();
        if (state.tspResult) renderTspMap(state.tspResult);
    });

    // Chart canvas hover listener
    const chartCanvas = $('inventoryChart');
    if (chartCanvas) {
        chartCanvas.addEventListener('mousemove', handleChartMouseMove);
        chartCanvas.addEventListener('mouseleave', () => {
            state.hoveredChartIndex = -1;
            renderInventoryChart();
        });
    }
}

/* ==========================================================================
   Capacity Controls & Presets
   ========================================================================== */
function handleSliderChange(val) {
    syncCapacity(val);

    // Debounce live C engine call for smooth responsiveness
    if (state.debounceTimer) clearTimeout(state.debounceTimer);
    state.debounceTimer = setTimeout(() => {
        runKnapsackOptimization(true); // silent = true
    }, 180);
}

function syncCapacity(val) {
    const num = Math.max(0.5, Math.min(100, parseFloat(val) || 15.0));
    state.capacity = num;
    if ($('globalCapacityInput')) $('globalCapacityInput').value = num.toFixed(1);
    if ($('capacitySlider')) $('capacitySlider').value = num;
    if ($('sliderValueBadge')) $('sliderValueBadge').textContent = `${num.toFixed(1)} kg`;
    updateCapacityMeter(state.knapsackResult ? state.knapsackResult.total_weight : 0);
    updatePresetButtons(num);
}

function applyPresetCapacity(num) {
    syncCapacity(num);
    runKnapsackOptimization();
}

function applyMaxInventoryCapacity() {
    const totalWeight = state.packages.reduce((sum, p) => sum + p.weight, 0);
    const rounded = Math.ceil(totalWeight);
    applyPresetCapacity(rounded);
}

function updatePresetButtons(currentCap) {
    document.querySelectorAll('.preset-btn').forEach(btn => {
        const text = btn.textContent;
        const btnVal = parseFloat(text);
        if (!isNaN(btnVal) && Math.abs(btnVal - currentCap) < 0.25) {
            btn.classList.add('active');
        } else {
            btn.classList.remove('active');
        }
    });
}

/* ==========================================================================
   C Engine Health & Status
   ========================================================================== */
async function checkCEngineStatus() {
    const badge = $('engineStatusBadge');
    const text = $('engineStatusText');
    const t0 = performance.now();

    try {
        const res = await fetch(`${API_BASE}/api/status`);
        const data = await res.json();
        const latency = Math.round(performance.now() - t0);

        if (data.success) {
            badge.style.background = 'var(--accent-green-subtle)';
            badge.style.borderColor = 'var(--accent-green-border)';
            text.innerHTML = `<strong>C Engine Active</strong> (${data.compiler || 'GCC'}) · ${latency}ms`;
        } else {
            throw new Error(data.error || 'Engine unreachable');
        }
    } catch (err) {
        badge.style.background = 'var(--primary-subtle)';
        badge.style.borderColor = 'rgba(225, 29, 72, 0.4)';
        text.innerHTML = `<span style="color:var(--primary)">C Engine Offline</span>`;
        showToast('Could not connect to C Algorithmic Engine.', 'error');
    }
}

/* ==========================================================================
   Tab Navigation
   ========================================================================== */
function switchTab(tabId) {
    state.activeTab = tabId;
    document.querySelectorAll('.tab-button').forEach(btn => btn.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(content => content.classList.remove('active'));

    const activeBtn = $(`tabBtn${tabId.charAt(0).toUpperCase() + tabId.slice(1)}`);
    const activeContent = $(`tabContent${tabId.charAt(0).toUpperCase() + tabId.slice(1)}`);

    if (activeBtn) activeBtn.classList.add('active');
    if (activeContent) activeContent.classList.add('active');

    if (tabId === 'knapsack') {
        setTimeout(renderInventoryChart, 50);
    } else if (tabId === 'tsp') {
        setTimeout(() => {
            if (state.tspResult) renderTspMap(state.tspResult);
            renderDistanceMatrixTable();
        }, 50);
    }
}

/* ==========================================================================
   Packages API & Inventory Table
   ========================================================================== */
async function loadPackages() {
    try {
        const res = await fetch(`${API_BASE}/api/packages`);
        const data = await res.json();
        if (data.success) {
            state.packages = data.packages || [];
            updateSummaryMetrics();
            renderAllPackagesTable(state.packages);
            renderInventoryChart();
        }
    } catch (err) {
        showToast('Error loading packages: ' + err.message, 'error');
    }
}

function updateSummaryMetrics() {
    const totalCount = state.packages.length;
    const totalWeight = state.packages.reduce((sum, p) => sum + p.weight, 0);
    const totalVal = state.packages.reduce((sum, p) => sum + p.value, 0);
    const avgVal = totalCount > 0 ? totalVal / totalCount : 0;

    $('statTotalPackages').textContent = totalCount;
    $('statTotalWeight').textContent = `${totalWeight.toFixed(2)} kg total weight`;
    $('statTotalValue').textContent = `₹${totalVal.toLocaleString()}`;
    $('statAvgValue').textContent = `Avg ₹${avgVal.toFixed(0)} / package`;
}

function handlePackageSort(criteria) {
    state.currentSort = criteria;
    const list = [...state.packages];

    switch (criteria) {
        case 'id_asc':
            list.sort((a, b) => a.id - b.id);
            break;
        case 'value_desc':
            list.sort((a, b) => b.value - a.value);
            break;
        case 'weight_asc':
            list.sort((a, b) => a.weight - b.weight);
            break;
        case 'density_desc':
            list.sort((a, b) => (b.value / b.weight) - (a.value / a.weight));
            break;
        case 'name_asc':
            list.sort((a, b) => a.name.localeCompare(b.name));
            break;
    }

    renderAllPackagesTable(list);
}

function renderAllPackagesTable(packagesList) {
    const tbody = $('allPackagesTbody');
    if (!tbody) return;
    tbody.innerHTML = '';

    if (packagesList.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="empty-state">No packages found. Click "Add New Package" above.</td></tr>`;
        return;
    }

    packagesList.forEach(p => {
        const tr = document.createElement('tr');
        const density = p.weight > 0 ? (p.value / p.weight).toFixed(1) : 0;
        tr.innerHTML = `
            <td><strong style="color:var(--text-muted); font-family:var(--font-mono);">#${p.id}</strong></td>
            <td><strong style="color:var(--text-primary); font-size:0.92rem;">${escapeHtml(p.name)}</strong></td>
            <td><span style="font-family:var(--font-mono);">${p.weight.toFixed(2)} kg</span></td>
            <td><span style="font-family:var(--font-mono); color:var(--accent-green); font-weight:700;">₹${p.value.toLocaleString()}</span></td>
            <td><span class="card-badge" style="font-size:0.75rem;">₹${density}/kg</span></td>
            <td>
                <div class="action-btn-group">
                    <button class="action-icon-btn" onclick="openEditPackageModal(${p.id})" title="Edit Package">
                        ✏️ Edit
                    </button>
                    <button class="action-icon-btn btn-delete" onclick="confirmDeletePackage(${p.id}, '${escapeHtml(p.name)}')" title="Delete Package">
                        🗑️ Delete
                    </button>
                </div>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

function filterPackagesTable(searchTerm) {
    const term = searchTerm.toLowerCase().trim();
    if (!term) {
        handlePackageSort(state.currentSort);
        return;
    }
    const filtered = state.packages.filter(p => 
        p.name.toLowerCase().includes(term) ||
        p.id.toString().includes(term)
    );
    renderAllPackagesTable(filtered);
}

/* ==========================================================================
   Package Modals & CRUD
   ========================================================================== */
function openAddPackageModal() {
    $('modalTitle').textContent = 'Add Package to Inventory';
    $('modalBody').innerHTML = `
        <form id="packageForm" onsubmit="handleSavePackage(event)">
            <input type="hidden" id="pkgId" value="">
            <div class="form-group">
                <label class="form-label" for="pkgName">Package Name / Item</label>
                <input type="text" id="pkgName" class="form-input" placeholder="e.g. Server Rack, Drone, GPU..." required autofocus>
            </div>
            <div class="form-group">
                <label class="form-label" for="pkgWeight">Weight (kg)</label>
                <input type="number" id="pkgWeight" class="form-input" placeholder="e.g. 2.50" step="0.05" min="0.05" required>
            </div>
            <div class="form-group">
                <label class="form-label" for="pkgValue">Monetary Value (₹)</label>
                <input type="number" id="pkgValue" class="form-input" placeholder="e.g. 45000" step="1" min="0" required>
            </div>
            <div class="form-actions">
                <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
                <button type="submit" class="btn btn-primary">Save to C Engine</button>
            </div>
        </form>
    `;
    showModal();
}

function openEditPackageModal(id) {
    const pkg = state.packages.find(p => p.id === id);
    if (!pkg) return;

    $('modalTitle').textContent = `Edit Package #${pkg.id}`;
    $('modalBody').innerHTML = `
        <form id="packageForm" onsubmit="handleSavePackage(event)">
            <input type="hidden" id="pkgId" value="${pkg.id}">
            <div class="form-group">
                <label class="form-label" for="pkgName">Package Name</label>
                <input type="text" id="pkgName" class="form-input" value="${escapeHtml(pkg.name)}" required autofocus>
            </div>
            <div class="form-group">
                <label class="form-label" for="pkgWeight">Weight (kg)</label>
                <input type="number" id="pkgWeight" class="form-input" value="${pkg.weight}" step="0.05" min="0.05" required>
            </div>
            <div class="form-group">
                <label class="form-label" for="pkgValue">Monetary Value (₹)</label>
                <input type="number" id="pkgValue" class="form-input" value="${pkg.value}" step="1" min="0" required>
            </div>
            <div class="form-actions">
                <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
                <button type="submit" class="btn btn-primary">Update Package</button>
            </div>
        </form>
    `;
    showModal();
}

async function handleSavePackage(e) {
    e.preventDefault();
    const id = $('pkgId').value;
    const name = $('pkgName').value.trim();
    const weight = parseFloat($('pkgWeight').value);
    const value = parseFloat($('pkgValue').value);

    if (!name || isNaN(weight) || weight <= 0 || isNaN(value) || value < 0) {
        showToast('Please enter a valid package name, positive weight, and non-negative value.', 'error');
        return;
    }

    try {
        let res;
        if (id) {
            res = await fetch(`${API_BASE}/api/packages/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name, weight, value })
            });
        } else {
            res = await fetch(`${API_BASE}/api/packages`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name, weight, value })
            });
        }

        const data = await res.json();
        if (data.success) {
            closeModal();
            showToast(id ? 'Package updated successfully!' : 'Package added to inventory!', 'success');
            await loadPackages();
            await runKnapsackOptimization();
        } else {
            throw new Error(data.error || 'Failed to save');
        }
    } catch (err) {
        showToast('Save error: ' + err.message, 'error');
    }
}

async function confirmDeletePackage(id, name) {
    if (!confirm(`Are you sure you want to delete package #${id} "${name}" from the warehouse?`)) {
        return;
    }

    try {
        const res = await fetch(`${API_BASE}/api/packages/${id}`, { method: 'DELETE' });
        const data = await res.json();
        if (data.success) {
            showToast(`Package #${id} deleted.`, 'info');
            await loadPackages();
            await runKnapsackOptimization();
        } else {
            throw new Error(data.error);
        }
    } catch (err) {
        showToast('Delete error: ' + err.message, 'error');
    }
}

/* ==========================================================================
   Locations API & Management
   ========================================================================== */
async function loadLocations() {
    try {
        const res = await fetch(`${API_BASE}/api/locations`);
        const data = await res.json();
        if (data.success) {
            state.locations = data.locations || [];
            $('statLocationsCount').textContent = state.locations.length;
            renderAllLocationsTable(state.locations);
            initDefaultDistanceMatrix();
            renderDistanceMatrixTable();
        }
    } catch (err) {
        showToast('Error loading locations: ' + err.message, 'error');
    }
}

function renderAllLocationsTable(locationsList) {
    const tbody = $('allLocationsTbody');
    if (!tbody) return;
    tbody.innerHTML = '';

    if (locationsList.length === 0) {
        tbody.innerHTML = `<tr><td colspan="3" class="empty-state">No locations registered. Add a destination hub to optimize delivery routes.</td></tr>`;
        return;
    }

    locationsList.forEach((loc, index) => {
        const tr = document.createElement('tr');
        const isWarehouse = index === 0;
        tr.innerHTML = `
            <td><strong style="color:var(--text-muted); font-family:var(--font-mono);">#${loc.id}</strong></td>
            <td>
                <span style="font-weight:600; color:var(--text-primary);">${escapeHtml(loc.name)}</span>
                ${isWarehouse ? '<span class="seq-node origin" style="margin-left:0.6rem; font-size:0.72rem;">Warehouse Origin (Start & Return)</span>' : ''}
            </td>
            <td>
                <div class="action-btn-group">
                    <button class="action-icon-btn" onclick="openEditLocationModal(${loc.id})" title="Edit Location">
                        ✏️ Edit
                    </button>
                    ${!isWarehouse ? `
                    <button class="action-icon-btn btn-delete" onclick="confirmDeleteLocation(${loc.id}, '${escapeHtml(loc.name)}')" title="Delete Location">
                        🗑️ Delete
                    </button>` : '<span style="font-size:0.75rem; color:var(--text-muted);">Root Hub</span>'}
                </div>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

function openAddLocationModal() {
    $('modalTitle').textContent = 'Add Delivery Destination';
    $('modalBody').innerHTML = `
        <form id="locationForm" onsubmit="handleSaveLocation(event)">
            <input type="hidden" id="locId" value="">
            <div class="form-group">
                <label class="form-label" for="locName">City / Hub Name</label>
                <input type="text" id="locName" class="form-input" placeholder="e.g. Hyderabad, Bengaluru, Chandigarh..." required autofocus>
            </div>
            <div class="form-actions">
                <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
                <button type="submit" class="btn btn-primary">Add Destination</button>
            </div>
        </form>
    `;
    showModal();
}

function openEditLocationModal(id) {
    const loc = state.locations.find(l => l.id === id);
    if (!loc) return;

    $('modalTitle').textContent = `Edit Location #${loc.id}`;
    $('modalBody').innerHTML = `
        <form id="locationForm" onsubmit="handleSaveLocation(event)">
            <input type="hidden" id="locId" value="${loc.id}">
            <div class="form-group">
                <label class="form-label" for="locName">City / Destination Name</label>
                <input type="text" id="locName" class="form-input" value="${escapeHtml(loc.name)}" required autofocus>
            </div>
            <div class="form-actions">
                <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
                <button type="submit" class="btn btn-primary">Save Changes</button>
            </div>
        </form>
    `;
    showModal();
}

async function handleSaveLocation(e) {
    e.preventDefault();
    const id = $('locId').value;
    const name = $('locName').value.trim();

    if (!name) return;

    try {
        let res;
        if (id) {
            res = await fetch(`${API_BASE}/api/locations/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name })
            });
        } else {
            res = await fetch(`${API_BASE}/api/locations`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name })
            });
        }

        const data = await res.json();
        if (data.success) {
            closeModal();
            showToast(id ? 'Location updated!' : 'Location added!', 'success');
            await loadLocations();
            await runTspOptimization();
        } else {
            throw new Error(data.error);
        }
    } catch (err) {
        showToast('Error saving location: ' + err.message, 'error');
    }
}

async function confirmDeleteLocation(id, name) {
    if (!confirm(`Are you sure you want to remove destination "${name}"?`)) return;

    try {
        const res = await fetch(`${API_BASE}/api/locations/${id}`, { method: 'DELETE' });
        const data = await res.json();
        if (data.success) {
            showToast(`Location deleted.`, 'info');
            await loadLocations();
            await runTspOptimization();
        } else {
            throw new Error(data.error);
        }
    } catch (err) {
        showToast('Error deleting location: ' + err.message, 'error');
    }
}

/* ==========================================================================
   C Optimization Algorithms (Knapsack & Branch and Bound)
   ========================================================================== */
async function runKnapsackOptimization(silent = false) {
    const btn = $('btnSolveKnapsack');
    const origText = btn ? btn.innerHTML : '';
    if (btn && !silent) btn.innerHTML = 'Solving in C...';

    try {
        const res = await fetch(`${API_BASE}/api/optimize/knapsack`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ capacity: state.capacity })
        });
        const data = await res.json();

        if (data.success) {
            state.knapsackResult = data;
            renderKnapsackSelectionResults(data);
            if (!silent) {
                showToast(`C 0/1 Knapsack (DP) completed in ${data.execution_time_ms || 1}ms! Max Value: ₹${data.max_value.toLocaleString()}`, 'success');
            }
        } else {
            throw new Error(data.error || 'Knapsack optimization failed');
        }
    } catch (err) {
        if (!silent) showToast('Knapsack Error: ' + err.message, 'error');
    } finally {
        if (btn && !silent) btn.innerHTML = origText;
    }
}

async function runBranchBoundOptimization() {
    const btn = $('btnSolveBranchBound');
    const origText = btn ? btn.innerHTML : '';
    if (btn) btn.innerHTML = 'Solving in C (B&B)...';

    try {
        const res = await fetch(`${API_BASE}/api/optimize/branch-bound`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ capacity: state.capacity })
        });
        const data = await res.json();

        if (data.success) {
            state.knapsackResult = data;
            renderKnapsackSelectionResults(data);
            showToast(`C Branch & Bound completed in ${data.execution_time_ms || 1}ms! Max Value: ₹${data.max_value.toLocaleString()}`, 'success');
        } else {
            throw new Error(data.error || 'Branch and Bound optimization failed');
        }
    } catch (err) {
        showToast('Branch & Bound Error: ' + err.message, 'error');
    } finally {
        if (btn) btn.innerHTML = origText;
    }
}

async function runAlgorithmComparison() {
    const btn = $('btnCompareAlgorithms');
    const origText = btn ? btn.innerHTML : '';
    if (btn) btn.innerHTML = 'Comparing in C...';

    try {
        const res = await fetch(`${API_BASE}/api/optimize/compare`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ capacity: state.capacity })
        });
        const data = await res.json();

        if (data.success) {
            const banner = $('comparisonBanner');
            if (banner) banner.classList.remove('hidden');

            $('compDpValue').textContent = `₹${data.dp_value.toLocaleString()}`;
            $('compDpSub').textContent = `${data.dp_count} selected · ${data.dp_weight.toFixed(2)} kg`;

            $('compBbValue').textContent = `₹${data.bb_value.toLocaleString()}`;
            $('compBbSub').textContent = `${data.bb_count} selected · ${data.bb_weight.toFixed(2)} kg`;

            $('compExecTime').textContent = `C runtime: ${data.execution_time_ms || 1}ms`;

            const matchBadge = $('comparisonMatchBadge');
            const statusText = $('compResultStatus');

            if (data.matches) {
                matchBadge.textContent = 'Exact Match Verified';
                matchBadge.style.color = 'var(--accent-green)';
                matchBadge.style.borderColor = 'var(--accent-green-border)';
                statusText.textContent = 'Both C algorithms found the identical optimal global maximum.';
                statusText.style.color = 'var(--accent-green)';
            } else {
                matchBadge.textContent = 'Discrepancy Detected';
                matchBadge.style.color = 'var(--primary)';
                matchBadge.style.borderColor = 'rgba(225, 29, 72, 0.4)';
                statusText.textContent = 'Difference observed between DP and B&B results.';
                statusText.style.color = 'var(--primary)';
            }

            showToast('Algorithm Comparison executed successfully in C!', 'info');
        }
    } catch (err) {
        showToast('Comparison Error: ' + err.message, 'error');
    } finally {
        if (btn) btn.innerHTML = origText;
    }
}

function renderKnapsackSelectionResults(result) {
    const tbody = $('selectedPackagesTbody');
    if (!tbody) return;
    tbody.innerHTML = '';

    const packages = result.packages || [];

    // Update capacity meter
    updateCapacityMeter(result.total_weight);

    // Update summary values
    $('statSelectedPackages').textContent = `${result.selected_count} / ${result.total_packages} items`;
    $('statSelectedValue').textContent = `Max Value: ₹${result.max_value.toLocaleString()}`;
    $('selectionTotalBadge').textContent = `Max Value: ₹${result.max_value.toLocaleString()} (${result.total_weight.toFixed(2)} kg)`;
    $('selectionSubtitle').textContent = `Solved via ${result.algorithm} at ${result.capacity.toFixed(1)} kg capacity`;

    if (packages.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="empty-state">No packages available.</td></tr>`;
        return;
    }

    // Sort with selected items first, then by value density
    const displayList = [...packages].sort((a, b) => {
        if (b.selected !== a.selected) return b.selected - a.selected;
        return (b.value / b.weight) - (a.value / a.weight);
    });

    displayList.forEach(p => {
        const tr = document.createElement('tr');
        if (p.selected === 1) tr.classList.add('row-selected');
        const density = p.weight > 0 ? (p.value / p.weight).toFixed(1) : 0;

        tr.innerHTML = `
            <td>
                ${p.selected === 1 
                    ? '<span class="badge-selected">✓ Selected</span>' 
                    : '<span class="badge-excluded">✕ Excluded</span>'}
            </td>
            <td><strong style="color:var(--text-muted); font-family:var(--font-mono);">#${p.id}</strong></td>
            <td><strong style="color:${p.selected === 1 ? 'var(--text-primary)' : 'var(--text-secondary)'};">${escapeHtml(p.name)}</strong></td>
            <td><span style="font-family:var(--font-mono);">${p.weight.toFixed(2)} kg</span></td>
            <td><span style="font-family:var(--font-mono); color:var(--accent-green); font-weight:700;">₹${p.value.toLocaleString()}</span></td>
            <td><span class="card-badge" style="font-size:0.75rem;">₹${density}/kg</span></td>
        `;
        tbody.appendChild(tr);
    });

    renderInventoryChart();
}

function updateCapacityMeter(currentWeight) {
    const maxCap = state.capacity;
    const percent = maxCap > 0 ? Math.min(100, Math.round((currentWeight / maxCap) * 100)) : 0;
    const fill = $('capacityMeterFill');
    if (fill) fill.style.width = `${percent}%`;

    const capText = $('meterCapacityText');
    if (capText) capText.textContent = `${currentWeight.toFixed(2)} / ${maxCap.toFixed(2)} kg`;

    const pctText = $('meterPercentText');
    if (pctText) pctText.textContent = `${percent}% utilized`;

    if (fill) {
        if (percent > 95) {
            fill.style.background = 'linear-gradient(90deg, #f59e0b, #e11d48)';
        } else {
            fill.style.background = 'linear-gradient(90deg, #10b981, #059669)';
        }
    }
}

/* ==========================================================================
   Export Functionality
   ========================================================================== */
function exportSelectedPackagesCSV() {
    if (!state.knapsackResult || !state.knapsackResult.packages) {
        showToast('Run optimization first before exporting.', 'info');
        return;
    }

    const selected = state.knapsackResult.packages.filter(p => p.selected === 1);
    if (selected.length === 0) {
        showToast('No packages currently selected in optimization plan.', 'info');
        return;
    }

    let csvContent = 'data:text/csv;charset=utf-8,ID,Package Name,Weight (kg),Value (INR)\n';
    selected.forEach(p => {
        csvContent += `${p.id},"${p.name.replace(/"/g, '""')}",${p.weight.toFixed(2)},${p.value.toFixed(2)}\n`;
    });
    csvContent += `\nTotal Weight,${state.knapsackResult.total_weight.toFixed(2)} kg\nTotal Value,${state.knapsackResult.max_value.toFixed(2)} INR\nCapacity,${state.knapsackResult.capacity.toFixed(2)} kg\n`;

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `warehouse_optimized_plan_${state.capacity}kg.csv`);
    document.body.appendChild(link);
    link.click();
    link.remove();

    showToast('Optimized package plan exported to CSV!', 'success');
}

function exportRoutePlan() {
    if (!state.tspResult || !state.tspResult.route_names) {
        showToast('Calculate TSP route first before exporting.', 'info');
        return;
    }

    const res = state.tspResult;
    let txt = `====================================================\n`;
    txt += `  WAREHOUSE OPTIMIZER - TSP DELIVERY ROUTE PLAN\n`;
    txt += `  Minimum Total Distance: ${res.min_distance} km\n`;
    txt += `  Total Hubs: ${res.location_count}\n`;
    txt += `====================================================\n\n`;
    txt += `DISPATCH SEQUENCE:\n`;

    res.route_names.forEach((name, idx) => {
        txt += `Step ${idx + 1}: ${name} ${idx === 0 ? '(Origin Warehouse Departure)' : (idx === res.route_names.length - 1 ? '(Return to Warehouse)' : '(Customer Hub Stop)')}\n`;
    });

    const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `tsp_delivery_route_${res.min_distance}km.txt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);

    showToast('Delivery route plan exported successfully!', 'success');
}

/* ==========================================================================
   Visualizations: HTML5 Canvas Inventory Chart (White & Green Theme)
   ========================================================================== */
function renderInventoryChart() {
    const canvas = $('inventoryChart');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);

    const w = rect.width;
    const h = rect.height;

    ctx.clearRect(0, 0, w, h);

    const pkgs = state.packages;
    if (pkgs.length === 0) {
        ctx.fillStyle = '#64748b';
        ctx.font = '14px Plus Jakarta Sans';
        ctx.textAlign = 'center';
        ctx.fillText('No inventory packages to display', w / 2, h / 2);
        return;
    }

    const padding = { top: 30, right: 30, bottom: 50, left: 60 };
    const chartW = w - padding.left - padding.right;
    const chartH = h - padding.top - padding.bottom;

    const maxVal = Math.max(...pkgs.map(p => p.value), 1000);
    const niceMax = Math.ceil(maxVal / 10000) * 10000;

    // Y-axis gridlines
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#64748b';
    ctx.font = '11px JetBrains Mono';
    ctx.textAlign = 'right';

    const steps = 4;
    for (let i = 0; i <= steps; i++) {
        const yVal = (niceMax / steps) * i;
        const y = padding.top + chartH - (i / steps) * chartH;
        ctx.beginPath();
        ctx.moveTo(padding.left, y);
        ctx.lineTo(w - padding.right, y);
        ctx.stroke();

        ctx.fillText(`₹${(yVal / 1000).toFixed(0)}k`, padding.left - 10, y + 4);
    }

    const selectedMap = {};
    if (state.knapsackResult && state.knapsackResult.packages) {
        state.knapsackResult.packages.forEach(p => {
            selectedMap[p.id] = (p.selected === 1);
        });
    }

    const barWidth = Math.min(36, Math.max(16, (chartW / pkgs.length) - 12));
    const stepX = chartW / pkgs.length;

    pkgs.forEach((p, i) => {
        const x = padding.left + i * stepX + (stepX - barWidth) / 2;
        const barH = (p.value / niceMax) * chartH;
        const y = padding.top + chartH - barH;
        const isSelected = selectedMap[p.id] === true;
        const isHovered = (state.hoveredChartIndex === i);

        // Bar gradient: Fresh Light Green for selected, Slate Gray for excluded
        const grad = ctx.createLinearGradient(x, y, x, padding.top + chartH);
        if (isSelected) {
            grad.addColorStop(0, '#10b981');
            grad.addColorStop(1, '#059669');
        } else {
            grad.addColorStop(0, isHovered ? '#94a3b8' : '#cbd5e1');
            grad.addColorStop(1, '#e2e8f0');
        }

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barH, [4, 4, 0, 0]);
        ctx.fill();

        if (isSelected) {
            ctx.strokeStyle = '#059669';
            ctx.lineWidth = isHovered ? 2 : 1;
            ctx.stroke();

            // Checkmark indicator in green
            ctx.fillStyle = '#059669';
            ctx.font = 'bold 11px Plus Jakarta Sans';
            ctx.textAlign = 'center';
            ctx.fillText('✓', x + barWidth / 2, y - 8);
        }

        // X-axis label
        ctx.fillStyle = isSelected ? '#047857' : '#475569';
        ctx.font = '600 10px Plus Jakarta Sans';
        ctx.textAlign = 'center';
        const truncatedName = p.name.length > 7 ? p.name.substring(0, 6) + '..' : p.name;
        ctx.fillText(truncatedName, x + barWidth / 2, padding.top + chartH + 18);

        // Weight sublabel
        ctx.fillStyle = '#64748b';
        ctx.font = '9px JetBrains Mono';
        ctx.fillText(`${p.weight}kg`, x + barWidth / 2, padding.top + chartH + 32);
    });

    if (state.hoveredChartIndex >= 0 && state.hoveredChartIndex < pkgs.length) {
        const p = pkgs[state.hoveredChartIndex];
        const isSelected = selectedMap[p.id] === true;
        const i = state.hoveredChartIndex;
        const x = padding.left + i * stepX + stepX / 2;
        const y = padding.top + chartH - ((p.value / niceMax) * chartH);

        drawChartTooltip(ctx, p, isSelected, x, Math.max(padding.top + 35, y));
    }
}

function drawChartTooltip(ctx, pkg, isSelected, x, y) {
    const text1 = `${pkg.name} (#${pkg.id})`;
    const text2 = `Value: ₹${pkg.value.toLocaleString()} | Weight: ${pkg.weight} kg`;
    const text3 = isSelected ? 'Status: SELECTED by C Engine' : 'Status: Excluded (Over Capacity)';

    ctx.font = 'bold 11px Plus Jakarta Sans';
    const textW = Math.max(ctx.measureText(text1).width, ctx.measureText(text2).width, ctx.measureText(text3).width);
    const boxW = textW + 24;
    const boxH = 65;
    let boxX = x - boxW / 2;
    if (boxX < 10) boxX = 10;
    if (boxX + boxW > ctx.canvas.width / (window.devicePixelRatio || 1) - 10) {
        boxX = ctx.canvas.width / (window.devicePixelRatio || 1) - boxW - 10;
    }

    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = isSelected ? '#059669' : '#cbd5e1';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(boxX, y - boxH - 10, boxW, boxH, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'left';
    ctx.fillText(text1, boxX + 12, y - boxH + 8);

    ctx.fillStyle = '#059669';
    ctx.font = '10px JetBrains Mono';
    ctx.fillText(text2, boxX + 12, y - boxH + 26);

    ctx.fillStyle = isSelected ? '#059669' : '#e11d48';
    ctx.font = '10px Plus Jakarta Sans';
    ctx.fillText(text3, boxX + 12, y - boxH + 44);
}

function handleChartMouseMove(e) {
    const canvas = $('inventoryChart');
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;

    const padding = { left: 60, right: 30 };
    const chartW = rect.width - padding.left - padding.right;
    const pkgs = state.packages;

    if (pkgs.length === 0) return;
    const stepX = chartW / pkgs.length;

    let foundIdx = -1;
    for (let i = 0; i < pkgs.length; i++) {
        const xStart = padding.left + i * stepX;
        const xEnd = xStart + stepX;
        if (mouseX >= xStart && mouseX <= xEnd) {
            foundIdx = i;
            break;
        }
    }

    if (foundIdx !== state.hoveredChartIndex) {
        state.hoveredChartIndex = foundIdx;
        renderInventoryChart();
    }
}

/* ==========================================================================
   TSP Route Optimizer, Map Canvas & Animation Player
   ========================================================================== */
function initDefaultDistanceMatrix() {
    const n = state.locations.length;
    if (n < 2) return;

    const baseSample = [
        [0, 25, 40, 15, 30, 50],
        [25, 0, 35, 20, 45, 60],
        [40, 35, 0, 30, 25, 45],
        [15, 20, 30, 0, 35, 55],
        [30, 45, 25, 35, 0, 20],
        [50, 60, 45, 55, 20, 0]
    ];

    state.distanceMatrix = [];
    for (let i = 0; i < n; i++) {
        state.distanceMatrix[i] = [];
        for (let j = 0; j < n; j++) {
            if (i === j) {
                state.distanceMatrix[i][j] = 0;
            } else if (i < 6 && j < 6) {
                state.distanceMatrix[i][j] = baseSample[i][j];
            } else {
                state.distanceMatrix[i][j] = Math.abs(i - j) * 15;
            }
        }
    }
}

function renderDistanceMatrixTable() {
    const wrapper = $('distanceMatrixWrapper');
    if (!wrapper) return;
    const locs = state.locations;
    const n = locs.length;

    if (n < 2) {
        wrapper.innerHTML = `<p class="empty-state">Need at least 2 destinations to configure distance matrix.</p>`;
        return;
    }

    let html = `<table class="matrix-table"><thead><tr><th>Hub</th>`;
    locs.forEach(l => {
        html += `<th>${escapeHtml(l.name.substring(0, 4))}</th>`;
    });
    html += `</tr></thead><tbody>`;

    for (let i = 0; i < n; i++) {
        html += `<tr><th>${escapeHtml(locs[i].name.substring(0, 8))}</th>`;
        for (let j = 0; j < n; j++) {
            const val = state.distanceMatrix[i] && state.distanceMatrix[i][j] !== undefined
                ? state.distanceMatrix[i][j] : (i === j ? 0 : 25);
            const isDiag = (i === j);
            html += `<td>
                <input type="number" 
                    class="matrix-input" 
                    id="dist_${i}_${j}" 
                    value="${val}" 
                    min="0" 
                    max="999" 
                    ${isDiag ? 'disabled' : ''} 
                    onchange="handleMatrixCellChange(${i}, ${j}, this.value)">
            </td>`;
        }
        html += `</tr>`;
    }
    html += `</tbody></table>`;
    wrapper.innerHTML = html;
}

function handleMatrixCellChange(i, j, val) {
    const dist = Math.max(0, parseInt(val, 10) || 0);
    state.distanceMatrix[i][j] = dist;
    state.distanceMatrix[j][i] = dist;
    const symInput = $(`dist_${j}_${i}`);
    if (symInput) symInput.value = dist;
}

function resetDefaultDistances() {
    initDefaultDistanceMatrix();
    renderDistanceMatrixTable();
    showToast('Distance matrix reset to default geography.', 'info');
}

async function runTspOptimization() {
    const btn = $('btnSolveTsp');
    const origText = btn ? btn.innerHTML : '';
    if (btn) btn.innerHTML = 'Solving in C...';

    try {
        const payload = {
            location_count: state.locations.length,
            matrix: state.distanceMatrix
        };

        const res = await fetch(`${API_BASE}/api/optimize/tsp`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        const data = await res.json();
        if (data.success) {
            state.tspResult = data;
            renderTspResults(data);
            showToast(`C TSP computed shortest route: ${data.min_distance} km (${data.execution_time_ms || 1}ms)`, 'success');
        } else {
            throw new Error(data.error || 'Failed to solve TSP in C');
        }
    } catch (err) {
        showToast('TSP Solver Error: ' + err.message, 'error');
    } finally {
        if (btn) btn.innerHTML = origText;
    }
}

function runTspWithCustomMatrix() {
    runTspOptimization();
}

function renderTspResults(result) {
    $('tspMinDistance').textContent = `${result.min_distance} km`;
    $('tspTotalStops').textContent = `${result.location_count} stops`;

    const container = $('tspSequenceContainer');
    if (container) {
        container.innerHTML = '';
        const routeNames = result.route_names || [];

        routeNames.forEach((name, idx) => {
            const isWarehouse = (idx === 0 || idx === routeNames.length - 1);
            const tag = document.createElement('span');
            tag.className = `seq-node ${isWarehouse ? 'origin' : ''}`;
            tag.id = `seqTag_${idx}`;
            tag.textContent = `${idx === 0 ? 'Start: ' : (idx === routeNames.length - 1 ? 'End: ' : `${idx}. `)}${name}`;
            container.appendChild(tag);

            if (idx < routeNames.length - 1) {
                const arrow = document.createElement('span');
                arrow.className = 'seq-arrow';
                arrow.textContent = '➔';
                container.appendChild(arrow);
            }
        });
    }

    renderTspMap(result);
}

function renderTspMap(result, activeLegIndex = -1) {
    const canvas = $('tspCanvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);

    const w = rect.width;
    const h = rect.height;

    ctx.clearRect(0, 0, w, h);

    const locs = result.locations || [];
    const n = locs.length;
    if (n < 2) return;

    const centerX = w / 2;
    const centerY = h / 2 - 10;
    const radiusX = Math.min(centerX - 80, 240);
    const radiusY = Math.min(centerY - 60, 150);

    const nodeCoords = [];
    for (let i = 0; i < n; i++) {
        const angle = -Math.PI / 2 + (i * 2 * Math.PI / n);
        nodeCoords.push({
            x: centerX + radiusX * Math.cos(angle),
            y: centerY + radiusY * Math.sin(angle),
            name: locs[i].name,
            id: locs[i].id,
            isOrigin: (i === 0)
        });
    }

    // Background connections
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
            ctx.beginPath();
            ctx.moveTo(nodeCoords[i].x, nodeCoords[i].y);
            ctx.lineTo(nodeCoords[j].x, nodeCoords[j].y);
            ctx.stroke();
        }
    }

    // Optimal Route in Fresh Light Green (#059669)
    const route = result.route || [];
    if (route.length > 1) {
        ctx.strokeStyle = '#059669';
        ctx.lineWidth = 3;
        ctx.shadowColor = 'rgba(5, 150, 105, 0.25)';
        ctx.shadowBlur = 8;

        ctx.beginPath();
        ctx.moveTo(nodeCoords[route[0]].x, nodeCoords[route[0]].y);
        for (let i = 1; i < route.length; i++) {
            ctx.lineTo(nodeCoords[route[i]].x, nodeCoords[route[i]].y);
        }
        ctx.stroke();
        ctx.shadowBlur = 0;

        // Directional arrows
        for (let i = 0; i < route.length - 1; i++) {
            const p1 = nodeCoords[route[i]];
            const p2 = nodeCoords[route[i + 1]];
            const midX = (p1.x + p2.x) / 2;
            const midY = (p1.y + p2.y) / 2;
            const angle = Math.atan2(p2.y - p1.y, p2.x - p1.x);

            const isCurrentLeg = (activeLegIndex === i);
            drawArrowHead(ctx, midX, midY, angle, isCurrentLeg ? 12 : 9, isCurrentLeg ? '#e11d48' : '#059669');
        }
    }

    // Highlight simulated vehicle position
    if (activeLegIndex >= 0 && activeLegIndex < route.length - 1) {
        const fromNode = nodeCoords[route[activeLegIndex]];
        const toNode = nodeCoords[route[activeLegIndex + 1]];
        
        ctx.strokeStyle = '#e11d48';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(fromNode.x, fromNode.y);
        ctx.lineTo(toNode.x, toNode.y);
        ctx.stroke();

        // Pulsing vehicle marker at midpoint
        const vehX = (fromNode.x + toNode.x) / 2;
        const vehY = (fromNode.y + toNode.y) / 2;
        ctx.fillStyle = '#e11d48';
        ctx.beginPath();
        ctx.arc(vehX, vehY, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
    }

    // Draw Nodes
    nodeCoords.forEach((node, idx) => {
        const stopIndex = route.indexOf(idx);

        // Origin: Crimson Red (#e11d48)
        // Hub: Fresh Green (#059669)
        const outerFill = node.isOrigin ? 'rgba(225, 29, 72, 0.15)' : 'rgba(5, 150, 105, 0.15)';
        const innerFill = node.isOrigin ? '#e11d48' : '#059669';

        ctx.fillStyle = outerFill;
        ctx.beginPath();
        ctx.arc(node.x, node.y, 22, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = innerFill;
        ctx.beginPath();
        ctx.arc(node.x, node.y, 14, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.5;
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 11px Plus Jakarta Sans';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(node.isOrigin ? 'W' : (stopIndex > 0 ? stopIndex : idx), node.x, node.y);

        ctx.fillStyle = node.isOrigin ? '#be123c' : '#0f172a';
        ctx.font = 'bold 12px Plus Jakarta Sans';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(node.name, node.x, node.y + 26);
    });
}

function drawArrowHead(ctx, x, y, angle, size, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(size, 0);
    ctx.lineTo(-size, -size * 0.7);
    ctx.lineTo(-size * 0.5, 0);
    ctx.lineTo(-size, size * 0.7);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
}

/* ==========================================================================
   Interactive Delivery Route Simulation Player
   ========================================================================== */
function toggleRouteSimulation() {
    const btn = $('btnSimulateTsp');
    const badge = $('simStatusBadge');
    const legText = $('simLegText');

    if (state.isSimulating) {
        // Stop
        clearInterval(state.simInterval);
        state.isSimulating = false;
        if (btn) btn.innerHTML = '▶️ Play Route Run';
        if (badge) badge.style.display = 'none';
        renderTspMap(state.tspResult, -1);
        document.querySelectorAll('.seq-node').forEach(t => t.classList.remove('active-leg'));
        return;
    }

    if (!state.tspResult || !state.tspResult.route || state.tspResult.route.length < 2) {
        showToast('Calculate TSP route first.', 'info');
        return;
    }

    state.isSimulating = true;
    state.simStep = 0;
    if (btn) btn.innerHTML = '⏹️ Stop Run';
    if (badge) badge.style.display = 'flex';

    const route = state.tspResult.route;
    const names = state.tspResult.route_names;
    const totalLegs = route.length - 1;

    function step() {
        if (!state.isSimulating) return;

        const currentFrom = names[state.simStep];
        const currentTo = names[state.simStep + 1];
        if (legText) legText.textContent = `${currentFrom} ➔ ${currentTo}`;

        document.querySelectorAll('.seq-node').forEach((t, i) => {
            if (i === state.simStep) t.classList.add('active-leg');
            else t.classList.remove('active-leg');
        });

        renderTspMap(state.tspResult, state.simStep);

        state.simStep++;
        if (state.simStep >= totalLegs) {
            setTimeout(() => {
                showToast(`Simulation completed! Full delivery route covered in ${state.tspResult.min_distance} km.`, 'success');
                toggleRouteSimulation();
            }, 1200);
            clearInterval(state.simInterval);
        }
    }

    step();
    state.simInterval = setInterval(step, 1400);
}

/* ==========================================================================
   Modals & Toast Utilities
   ========================================================================== */
function showModal() {
    const backdrop = $('appModalBackdrop');
    if (backdrop) backdrop.classList.remove('hidden');
}

function closeModal() {
    const backdrop = $('appModalBackdrop');
    if (backdrop) backdrop.classList.add('hidden');
}

window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
});

document.addEventListener('click', (e) => {
    if (e.target.id === 'appModalBackdrop') closeModal();
});

function showToast(message, type = 'info') {
    const container = $('toastContainer');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    const icon = type === 'success' ? '✓' : (type === 'error' ? '✕' : 'ℹ');
    toast.innerHTML = `<span style="font-weight:700;">${icon}</span> <span>${escapeHtml(message)}</span>`;

    container.appendChild(toast);

    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateX(100%)';
        toast.style.transition = 'all 0.3s ease';
        setTimeout(() => toast.remove(), 300);
    }, 4000);
}

function escapeHtml(str) {
    if (!str) return '';
    return str.replace(/[&<>"']/g, (m) => {
        switch (m) {
            case '&': return '&amp;';
            case '<': return '&lt;';
            case '>': return '&gt;';
            case '"': return '&quot;';
            case "'": return '&#039;';
            default: return m;
        }
    });
}
