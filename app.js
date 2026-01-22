// ============= GLOBAL STATE =============
const AppState = {
    currentTab: 'home',
    currentTheme: 'light',
    salesData: [],
    settings: {
        dailyTarget: 25000,
        weeklyTarget: 175000,
        monthlyTarget: 750000,
        currency: 'PKR'
    },
    currentMonth: new Date(),
    chartInstances: {},
    deviceId: generateUUID(),
    isOnline: navigator.onLine,
    syncQueue: [],
    currentPeriod: 30,
    currentChartType: 'line'
};

// ============= INDEXEDDB SETUP =============
const DB_NAME = 'SalesPulseDB';
const DB_VERSION = 1;
let db;

async function initDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        
        request.onerror = (event) => {
            console.error('IndexedDB error:', event.target.error);
            reject(event.target.error);
        };
        
        request.onsuccess = (event) => {
            db = event.target.result;
            resolve(db);
        };
        
        request.onupgradeneeded = (event) => {
            const db = event.target.result;
            
            // Sales object store
            if (!db.objectStoreNames.contains('sales')) {
                const salesStore = db.createObjectStore('sales', { keyPath: 'date' });
                salesStore.createIndex('amount', 'amount', { unique: false });
                salesStore.createIndex('createdAt', 'createdAt', { unique: false });
                salesStore.createIndex('synced', 'synced', { unique: false });
            }
            
            // Settings object store
            if (!db.objectStoreNames.contains('settings')) {
                db.createObjectStore('settings', { keyPath: 'key' });
            }
        };
    });
}

// CRUD Operations for IndexedDB
async function saveSale(saleData) {
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(['sales'], 'readwrite');
        const store = transaction.objectStore('sales');
        const request = store.put(saleData);
        
        request.onsuccess = () => resolve(request.result);
        request.onerror = (event) => reject(event.target.error);
    });
}

async function getSale(date) {
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(['sales'], 'readonly');
        const store = transaction.objectStore('sales');
        const request = store.get(date);
        
        request.onsuccess = () => resolve(request.result);
        request.onerror = (event) => reject(event.target.error);
    });
}

async function getAllSales() {
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(['sales'], 'readonly');
        const store = transaction.objectStore('sales');
        const request = store.getAll();
        
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = (event) => reject(event.target.error);
    });
}

async function updateSale(date, data) {
    const sale = await getSale(date);
    if (sale) {
        const updatedSale = { ...sale, ...data, updatedAt: new Date().toISOString() };
        return saveSale(updatedSale);
    }
    return null;
}

async function deleteSale(date) {
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(['sales'], 'readwrite');
        const store = transaction.objectStore('sales');
        const request = store.delete(date);
        
        request.onsuccess = () => resolve(true);
        request.onerror = (event) => reject(event.target.error);
    });
}

async function saveSettings(settings) {
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(['settings'], 'readwrite');
        const store = transaction.objectStore('settings');
        const data = { 
            key: 'appSettings', 
            ...settings,
            updatedAt: new Date().toISOString()
        };
        const request = store.put(data);
        
        request.onsuccess = () => resolve(request.result);
        request.onerror = (event) => reject(event.target.error);
    });
}

async function getSettings() {
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(['settings'], 'readonly');
        const store = transaction.objectStore('settings');
        const request = store.get('appSettings');
        
        request.onsuccess = () => resolve(request.result);
        request.onerror = (event) => reject(event.target.error);
    });
}

// ============= CALCULATIONS =============
function calculateTodaySale() {
    const today = formatDate(new Date());
    const sale = AppState.salesData.find(s => s.date === today);
    return sale ? sale.amount : 0;
}

function calculateYesterdaySale() {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const sale = AppState.salesData.find(s => s.date === formatDate(yesterday));
    return sale ? sale.amount : 0;
}

function calculateWeekSales() {
    const weekAgo = new Date();
    weekAgo.setDate(weekAgo.getDate() - 7);
    return AppState.salesData
        .filter(s => new Date(s.date) >= weekAgo)
        .reduce((sum, s) => sum + s.amount, 0);
}

function calculateMonthSales() {
    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();
    return AppState.salesData
        .filter(s => {
            const d = new Date(s.date);
            return d.getMonth() === currentMonth && d.getFullYear() === currentYear;
        })
        .reduce((sum, s) => sum + s.amount, 0);
}

function calculateStreak() {
    if (AppState.salesData.length === 0) {
        return { current: 0, best: 0 };
    }
    
    // Sort sales by date descending
    const sorted = [...AppState.salesData].sort((a, b) => 
        new Date(b.date) - new Date(a.date)
    );
    
    let currentStreak = 0;
    let bestStreak = 0;
    let tempStreak = 0;
    
    // Calculate current streak
    let checkDate = new Date();
    for (let i = 0; i < 365; i++) { // Check up to 1 year
        const dateStr = formatDate(checkDate);
        const saleExists = sorted.some(s => s.date === dateStr);
        
        if (saleExists) {
            currentStreak++;
        } else {
            break;
        }
        checkDate.setDate(checkDate.getDate() - 1);
    }
    
    // Calculate best streak
    const dates = sorted.map(s => new Date(s.date)).sort((a, b) => a - b);
    if (dates.length > 0) {
        tempStreak = 1;
        bestStreak = 1;
        
        for (let i = 1; i < dates.length; i++) {
            const prevDate = dates[i - 1];
            const currDate = dates[i];
            const diffDays = Math.floor((currDate - prevDate) / (1000 * 60 * 60 * 24));
            
            if (diffDays === 1) {
                tempStreak++;
            } else {
                bestStreak = Math.max(bestStreak, tempStreak);
                tempStreak = 1;
            }
        }
        bestStreak = Math.max(bestStreak, tempStreak);
    }
    
    return { current: currentStreak, best: bestStreak };
}

function calculateTrend(period = 7) {
    const now = new Date();
    const periodStart = new Date(now);
    periodStart.setDate(periodStart.getDate() - period);
    
    const previousStart = new Date(periodStart);
    previousStart.setDate(previousStart.getDate() - period);
    
    const currentPeriod = AppState.salesData
        .filter(s => new Date(s.date) >= periodStart && new Date(s.date) < now)
        .reduce((sum, s) => sum + s.amount, 0);
        
    const previousPeriod = AppState.salesData
        .filter(s => new Date(s.date) >= previousStart && new Date(s.date) < periodStart)
        .reduce((sum, s) => sum + s.amount, 0);
    
    if (previousPeriod === 0) return currentPeriod > 0 ? 100 : 0;
    return ((currentPeriod - previousPeriod) / previousPeriod) * 100;
}

function getLast7DaysData() {
    const labels = [];
    const data = [];
    
    for (let i = 6; i >= 0; i--) {
        const date = new Date();
        date.setDate(date.getDate() - i);
        const dateStr = formatDate(date);
        labels.push(formatDateDisplay(dateStr));
        
        const sale = AppState.salesData.find(s => s.date === dateStr);
        data.push(sale ? sale.amount : 0);
    }
    
    return { labels, data };
}

function getDataForPeriod(period) {
    const labels = [];
    const values = [];
    const now = new Date();
    
    for (let i = period - 1; i >= 0; i--) {
        const date = new Date(now);
        date.setDate(date.getDate() - i);
        const dateStr = formatDate(date);
        labels.push(formatDateDisplay(dateStr));
        
        const sale = AppState.salesData.find(s => s.date === dateStr);
        values.push(sale ? sale.amount : 0);
    }
    
    return { labels, values };
}

// ============= UI RENDERING =============
function renderHome() {
    // Update stat cards
    const todaySale = calculateTodaySale();
    document.getElementById('today-sale').textContent = formatCurrency(todaySale);
    document.getElementById('today-target').textContent = `Target: ${formatCurrency(AppState.settings.dailyTarget)}`;
    document.getElementById('today-target').className = `stat-target ${todaySale >= AppState.settings.dailyTarget ? 'success-text' : 'error-text'}`;
    
    const yesterdaySale = calculateYesterdaySale();
    document.getElementById('yesterday-sale').textContent = formatCurrency(yesterdaySale);
    
    const weekSales = calculateWeekSales();
    document.getElementById('week-sales').textContent = formatCurrency(weekSales);
    document.getElementById('week-target').textContent = `Target: ${formatCurrency(AppState.settings.weeklyTarget)}`;
    
    const monthSales = calculateMonthSales();
    document.getElementById('month-sales').textContent = formatCurrency(monthSales);
    document.getElementById('month-target').textContent = `Target: ${formatCurrency(AppState.settings.monthlyTarget)}`;
    
    // Update streaks
    const streaks = calculateStreak();
    document.getElementById('current-streak').textContent = streaks.current + ' days';
    document.getElementById('best-streak').textContent = streaks.best + ' days';
    
    // Render mini chart
    renderMiniChart();
    
    // Render recent sales list
    renderSalesList();
}

function renderMiniChart() {
    const ctx = document.getElementById('mini-chart');
    if (!ctx) return;
    
    const ctx2d = ctx.getContext('2d');
    if (!ctx2d) return;
    
    const last7Days = getLast7DaysData();
    
    if (AppState.chartInstances.mini) {
        AppState.chartInstances.mini.destroy();
    }
    
    AppState.chartInstances.mini = new Chart(ctx2d, {
        type: 'line',
        data: {
            labels: last7Days.labels,
            datasets: [{
                label: 'Daily Sales',
                data: last7Days.data,
                borderColor: getComputedStyle(document.documentElement)
                    .getPropertyValue('--primary'),
                backgroundColor: 'rgba(33, 150, 243, 0.1)',
                tension: 0.4,
                fill: true,
                borderWidth: 2
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: {
                    callbacks: {
                        label: (context) => formatCurrency(context.parsed.y)
                    }
                }
            },
            scales: {
                y: {
                    beginAtZero: true,
                    ticks: {
                        callback: (value) => formatCurrency(value, true)
                    },
                    grid: {
                        color: 'rgba(0, 0, 0, 0.05)'
                    }
                },
                x: {
                    grid: {
                        display: false
                    }
                }
            }
        }
    });
}

function renderAnalytics(period = AppState.currentPeriod, chartType = AppState.currentChartType) {
    const ctx = document.getElementById('main-chart');
    if (!ctx) return;
    
    const ctx2d = ctx.getContext('2d');
    if (!ctx2d) return;
    
    const data = getDataForPeriod(period);
    
    if (AppState.chartInstances.main) {
        AppState.chartInstances.main.destroy();
    }
    
    AppState.chartInstances.main = new Chart(ctx2d, {
        type: chartType,
        data: {
            labels: data.labels,
            datasets: [{
                label: `Sales (${period} days)`,
                data: data.values,
                borderColor: getComputedStyle(document.documentElement)
                    .getPropertyValue('--primary'),
                backgroundColor: chartType === 'bar' 
                    ? getComputedStyle(document.documentElement).getPropertyValue('--primary')
                    : 'rgba(33, 150, 243, 0.2)',
                tension: 0.4,
                fill: chartType === 'line',
                borderWidth: 2
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: true },
                tooltip: {
                    callbacks: {
                        label: (context) => formatCurrency(context.parsed.y)
                    }
                }
            },
            scales: {
                y: {
                    beginAtZero: true,
                    ticks: {
                        callback: (value) => formatCurrency(value, true)
                    },
                    grid: {
                        color: 'rgba(0, 0, 0, 0.05)'
                    }
                },
                x: {
                    grid: {
                        display: false
                    }
                }
            }
        }
    });
    
    // Update active buttons
    document.querySelectorAll('.period-btn').forEach(btn => {
        btn.classList.toggle('active', parseInt(btn.dataset.period) === period);
    });
    
    document.querySelectorAll('.chart-type-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.type === chartType);
    });
    
    // Render donut chart
    renderDonutChart();
    
    // Render heatmap
    renderHeatmap();
}

function renderDonutChart() {
    const ctx = document.getElementById('donut-chart');
    if (!ctx) return;
    
    const ctx2d = ctx.getContext('2d');
    if (!ctx2d) return;
    
    const now = new Date();
    const month = now.getMonth();
    const year = now.getFullYear();
    
    // Calculate monthly comparison
    const currentMonthSales = AppState.salesData
        .filter(s => {
            const d = new Date(s.date);
            return d.getMonth() === month && d.getFullYear() === year;
        })
        .reduce((sum, s) => sum + s.amount, 0);
    
    const lastMonth = month === 0 ? 11 : month - 1;
    const lastMonthYear = month === 0 ? year - 1 : year;
    const lastMonthSales = AppState.salesData
        .filter(s => {
            const d = new Date(s.date);
            return d.getMonth() === lastMonth && d.getFullYear() === lastMonthYear;
        })
        .reduce((sum, s) => sum + s.amount, 0);
    
    if (AppState.chartInstances.donut) {
        AppState.chartInstances.donut.destroy();
    }
    
    AppState.chartInstances.donut = new Chart(ctx2d, {
        type: 'doughnut',
        data: {
            labels: ['Current Month', 'Last Month'],
            datasets: [{
                data: [currentMonthSales, lastMonthSales],
                backgroundColor: [
                    getComputedStyle(document.documentElement).getPropertyValue('--primary'),
                    getComputedStyle(document.documentElement).getPropertyValue('--secondary')
                ],
                borderWidth: 1
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: 'bottom'
                },
                tooltip: {
                    callbacks: {
                        label: (context) => formatCurrency(context.parsed)
                    }
                }
            }
        }
    });
}

function renderHeatmap() {
    const container = document.getElementById('heatmap-calendar');
    if (!container) return;
    
    container.innerHTML = '';
    
    // Create a simple heatmap for last 30 days
    const heatmapData = [];
    const now = new Date();
    
    for (let i = 29; i >= 0; i--) {
        const date = new Date(now);
        date.setDate(date.getDate() - i);
        const dateStr = formatDate(date);
        const sale = AppState.salesData.find(s => s.date === dateStr);
        heatmapData.push({
            date: dateStr,
            amount: sale ? sale.amount : 0
        });
    }
    
    // Group by weeks
    const weeks = [];
    for (let i = 0; i < heatmapData.length; i += 7) {
        weeks.push(heatmapData.slice(i, i + 7));
    }
    
    const heatmapHtml = `
        <div class="heatmap-header">
            <h4>Sales Heatmap (Last 30 Days)</h4>
            <div class="heatmap-legend">
                <span class="legend-item low">Low</span>
                <span class="legend-item medium">Medium</span>
                <span class="legend-item high">High</span>
            </div>
        </div>
        <div class="heatmap-grid">
            ${weeks.map(week => `
                <div class="heatmap-week">
                    ${week.map(day => {
                        const intensity = Math.min(Math.floor(day.amount / 10000), 4);
                        return `<div class="heatmap-day intensity-${intensity}" title="${formatDateDisplay(day.date)}: ${formatCurrency(day.amount)}"></div>`;
                    }).join('')}
                </div>
            `).join('')}
        </div>
    `;
    
    container.innerHTML = heatmapHtml;
    
    // Add heatmap styles
    if (!document.querySelector('#heatmap-styles')) {
        const style = document.createElement('style');
        style.id = 'heatmap-styles';
        style.textContent = `
            .heatmap-calendar {
                background-color: var(--surface);
                border-radius: 12px;
                padding: 1.5rem;
                margin-bottom: 1.5rem;
                box-shadow: 0 2px 8px var(--shadow);
            }
            .heatmap-header {
                display: flex;
                justify-content: space-between;
                align-items: center;
                margin-bottom: 1rem;
            }
            .heatmap-legend {
                display: flex;
                gap: 0.5rem;
                align-items: center;
            }
            .legend-item {
                width: 12px;
                height: 12px;
                border-radius: 2px;
            }
            .legend-item.low { background-color: #ebedf0; }
            .legend-item.medium { background-color: #9be9a8; }
            .legend-item.high { background-color: #216e39; }
            .heatmap-grid {
                display: flex;
                gap: 2px;
            }
            .heatmap-week {
                display: flex;
                flex-direction: column;
                gap: 2px;
            }
            .heatmap-day {
                width: 12px;
                height: 12px;
                border-radius: 2px;
                background-color: #ebedf0;
            }
            .heatmap-day.intensity-1 { background-color: #9be9a8; }
            .heatmap-day.intensity-2 { background-color: #40c463; }
            .heatmap-day.intensity-3 { background-color: #30a14e; }
            .heatmap-day.intensity-4 { background-color: #216e39; }
        `;
        document.head.appendChild(style);
    }
}

function renderCalendar() {
    const grid = document.getElementById('calendar-grid');
    if (!grid) return;
    
    grid.innerHTML = '';
    
    const year = AppState.currentMonth.getFullYear();
    const month = AppState.currentMonth.getMonth();
    
    // Update header
    document.getElementById('current-month').textContent = 
        AppState.currentMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    
    // Add weekday headers
    const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    weekdays.forEach(day => {
        const header = document.createElement('div');
        header.className = 'calendar-header';
        header.textContent = day;
        grid.appendChild(header);
    });
    
    // Calculate first day and total days
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    
    // Add empty cells for days before month starts
    for (let i = 0; i < firstDay; i++) {
        const empty = document.createElement('div');
        empty.className = 'calendar-cell empty';
        grid.appendChild(empty);
    }
    
    // Add days
    const today = new Date();
    let daysWithSales = 0;
    let monthlyTotal = 0;
    let aboveTargetDays = 0;
    
    for (let day = 1; day <= daysInMonth; day++) {
        const cell = document.createElement('div');
        cell.className = 'calendar-cell';
        
        const date = new Date(year, month, day);
        const dateStr = formatDate(date);
        const sale = AppState.salesData.find(s => s.date === dateStr);
        
        // Add day number
        const dayNum = document.createElement('div');
        dayNum.className = 'day-number';
        dayNum.textContent = day;
        cell.appendChild(dayNum);
        
        // Add sale amount if exists
        if (sale) {
            daysWithSales++;
            monthlyTotal += sale.amount;
            
            const amount = document.createElement('div');
            amount.className = 'day-amount';
            amount.textContent = formatCurrency(sale.amount, true);
            cell.appendChild(amount);
            
            // Color code based on target
            if (sale.amount >= AppState.settings.dailyTarget) {
                cell.classList.add('above-target');
                aboveTargetDays++;
            } else {
                cell.classList.add('below-target');
            }
        } else if (date < today && date.getMonth() === today.getMonth()) {
            cell.classList.add('no-entry');
        }
        
        // Highlight today
        if (date.toDateString() === today.toDateString()) {
            cell.classList.add('today');
        }
        
        // Click handler
        if (date <= today) {
            cell.addEventListener('click', () => openSaleModal(dateStr, sale));
        }
        
        grid.appendChild(cell);
    }
    
    // Update calendar stats
    updateCalendarStats(daysWithSales, monthlyTotal, aboveTargetDays);
}

function updateCalendarStats(daysWithSales, monthlyTotal, aboveTargetDays) {
    document.getElementById('days-with-sales').textContent = daysWithSales;
    document.getElementById('month-total').textContent = formatCurrency(monthlyTotal);
    document.getElementById('above-target').textContent = aboveTargetDays + ' days';
}

function renderSettings() {
    document.getElementById('daily-target').value = AppState.settings.dailyTarget;
    document.getElementById('weekly-target').value = AppState.settings.weeklyTarget;
    document.getElementById('monthly-target').value = AppState.settings.monthlyTarget;
    document.getElementById('theme-select').value = AppState.currentTheme;
}

function renderSalesList(searchTerm = '') {
    const list = document.getElementById('sales-list');
    if (!list) return;
    
    list.innerHTML = '';
    
    let filtered = [...AppState.salesData];
    if (searchTerm) {
        filtered = filtered.filter(s => 
            s.date.includes(searchTerm) || 
            (s.notes && s.notes.toLowerCase().includes(searchTerm.toLowerCase()))
        );
    }
    
    filtered.sort((a, b) => new Date(b.date) - new Date(a.date));
    
    if (filtered.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = searchTerm ? 'No matching sales found' : 'No sales recorded yet';
        list.appendChild(empty);
        return;
    }
    
    filtered.slice(0, 10).forEach(sale => {
        const item = document.createElement('div');
        item.className = 'sale-item';
        item.innerHTML = `
            <div class="sale-date">${formatDateDisplay(sale.date)}</div>
            <div class="sale-amount">${formatCurrency(sale.amount)}</div>
            ${sale.notes ? `<div class="sale-notes">${sale.notes}</div>` : ''}
            <div class="sale-actions">
                <button onclick="editSale('${sale.date}')">Edit</button>
                <button onclick="deleteSaleConfirm('${sale.date}')">Delete</button>
            </div>
        `;
        list.appendChild(item);
    });
}

// ============= MODAL HANDLING =============
function openSaleModal(date = null, existingSale = null) {
    const modal = document.getElementById('sale-modal');
    const dateInput = document.getElementById('sale-date');
    const amountInput = document.getElementById('sale-amount');
    const notesInput = document.getElementById('sale-notes');
    const charCount = document.querySelector('.char-count');
    
    // Set max date to today
    dateInput.max = formatDate(new Date());
    
    if (date) {
        dateInput.value = date;
        dateInput.disabled = true;
    } else {
        dateInput.value = formatDate(new Date());
        dateInput.disabled = false;
    }
    
    if (existingSale) {
        amountInput.value = existingSale.amount;
        notesInput.value = existingSale.notes || '';
        modal.dataset.mode = 'edit';
        modal.dataset.date = date;
    } else {
        amountInput.value = '';
        notesInput.value = '';
        modal.dataset.mode = 'add';
        delete modal.dataset.date;
    }
    
    // Update character count
    charCount.textContent = `${notesInput.value.length}/200`;
    
    modal.classList.remove('hidden');
    amountInput.focus();
}

function closeSaleModal() {
    document.getElementById('sale-modal').classList.add('hidden');
}

async function saveSaleFromModal() {
    const modal = document.getElementById('sale-modal');
    const date = document.getElementById('sale-date').value;
    const amount = parseFloat(document.getElementById('sale-amount').value);
    const notes = document.getElementById('sale-notes').value.trim();
    
    // Validation
    if (!date || !amount || isNaN(amount) || amount <= 0) {
        showToast('Please enter valid date and amount', 'error');
        return;
    }
    
    const saleData = {
        date,
        amount,
        notes,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        deviceId: AppState.deviceId,
        synced: false
    };
    
    try {
        // Check for duplicate (only for new entries)
        if (modal.dataset.mode === 'add') {
            const existing = await getSale(date);
            if (existing) {
                showToast('Sale already exists for this date', 'error');
                return;
            }
        }
        
        // Save to IndexedDB
        await saveSale(saleData);
        
        // Update state
        const index = AppState.salesData.findIndex(s => s.date === date);
        if (index >= 0) {
            AppState.salesData[index] = saleData;
        } else {
            AppState.salesData.push(saleData);
        }
        
        // Sync to Firebase
        if (AppState.isOnline && window.syncSaleToFirebase) {
            syncSaleToFirebase(saleData);
        } else {
            AppState.syncQueue.push(saleData);
        }
        
        // Update UI
        closeSaleModal();
        renderCurrentTab();
        showToast('Sale saved successfully', 'success');
        
    } catch (error) {
        console.error('Error saving sale:', error);
        showToast('Error saving sale', 'error');
    }
}

function editSale(date) {
    const sale = AppState.salesData.find(s => s.date === date);
    if (sale) {
        openSaleModal(date, sale);
    }
}

function deleteSaleConfirm(date) {
    const sale = AppState.salesData.find(s => s.date === date);
    if (!sale) return;
    
    const modal = document.getElementById('confirm-modal');
    const message = document.getElementById('confirm-message');
    const cancelBtn = document.getElementById('confirm-cancel');
    const okBtn = document.getElementById('confirm-ok');
    
    message.textContent = `Delete sale for ${formatDateDisplay(date)} (${formatCurrency(sale.amount)})?`;
    
    // Remove existing listeners
    const newCancelBtn = cancelBtn.cloneNode(true);
    const newOkBtn = okBtn.cloneNode(true);
    cancelBtn.parentNode.replaceChild(newCancelBtn, cancelBtn);
    okBtn.parentNode.replaceChild(newOkBtn, okBtn);
    
    // Add new listeners
    newCancelBtn.addEventListener('click', () => {
        modal.classList.add('hidden');
    });
    
    newOkBtn.addEventListener('click', async () => {
        modal.classList.add('hidden');
        await deleteSaleAction(date);
    });
    
    modal.classList.remove('hidden');
}

async function deleteSaleAction(date) {
    try {
        // Delete from IndexedDB
        await deleteSale(date);
        
        // Update state
        AppState.salesData = AppState.salesData.filter(s => s.date !== date);
        
        // Delete from Firebase if online
        if (AppState.isOnline && window.deleteSaleFromFirebase) {
            deleteSaleFromFirebase(date);
        }
        
        // Update UI
        renderCurrentTab();
        showToast('Sale deleted successfully', 'success');
        
    } catch (error) {
        console.error('Error deleting sale:', error);
        showToast('Error deleting sale', 'error');
    }
}

// ============= EVENT LISTENERS =============
function initEventListeners() {
    // Bottom navigation
    document.querySelectorAll('#bottom-nav button').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const tab = e.currentTarget.dataset.tab;
            switchTab(tab);
        });
    });
    
    // FAB
    document.getElementById('fab').addEventListener('click', () => {
        openSaleModal();
    });
    
    // Quick amount buttons
    document.querySelectorAll('.quick-amount').forEach(btn => {
        btn.addEventListener('click', (e) => {
            document.getElementById('sale-amount').value = e.target.dataset.amount;
        });
    });
    
    // Calendar navigation
    document.getElementById('prev-month').addEventListener('click', () => {
        AppState.currentMonth.setMonth(AppState.currentMonth.getMonth() - 1);
        renderCalendar();
    });
    
    document.getElementById('next-month').addEventListener('click', () => {
        AppState.currentMonth.setMonth(AppState.currentMonth.getMonth() + 1);
        renderCalendar();
    });
    
    // Theme change
    document.getElementById('theme-select').addEventListener('change', (e) => {
        changeTheme(e.target.value);
    });
    
    // Theme toggle button
    document.getElementById('theme-toggle').addEventListener('click', () => {
        const currentTheme = document.documentElement.getAttribute('data-theme');
        const themes = ['light', 'dark', 'ocean-blue', 'forest-green', 'sunset-orange'];
        const currentIndex = themes.indexOf(currentTheme);
        const nextIndex = (currentIndex + 1) % themes.length;
        changeTheme(themes[nextIndex]);
    });
    
    // Settings inputs
    document.getElementById('save-targets').addEventListener('click', updateTargets);
    
    // Data management
    document.getElementById('export-btn').addEventListener('click', exportData);
    document.getElementById('import-btn').addEventListener('click', () => {
        document.getElementById('import-file').click();
    });
    document.getElementById('import-file').addEventListener('change', importData);
    document.getElementById('clear-btn').addEventListener('click', clearAllData);
    
    // Search
    const searchInput = document.getElementById('search-input');
    if (searchInput) {
        let searchTimeout;
        searchInput.addEventListener('input', (e) => {
            clearTimeout(searchTimeout);
            searchTimeout = setTimeout(() => {
                renderSalesList(e.target.value);
            }, 300);
        });
    }
    
    // Online/offline detection
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    
    // Chart controls
    document.querySelectorAll('.period-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const period = parseInt(e.target.dataset.period);
            AppState.currentPeriod = period;
            renderAnalytics(period, AppState.currentChartType);
        });
    });
    
    document.querySelectorAll('.chart-type-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            AppState.currentChartType = e.target.dataset.type;
            renderAnalytics(AppState.currentPeriod, e.target.dataset.type);
        });
    });
    
    document.getElementById('export-chart').addEventListener('click', () => {
        const chart = AppState.chartInstances.main;
        if (chart) {
            const link = document.createElement('a');
            link.download = `sales-chart-${formatDate(new Date())}.png`;
            link.href = chart.toBase64Image();
            link.click();
            showToast('Chart exported successfully', 'success');
        }
    });
    
    // Notes character count
    const notesInput = document.getElementById('sale-notes');
    const charCount = document.querySelector('.char-count');
    if (notesInput && charCount) {
        notesInput.addEventListener('input', (e) => {
            charCount.textContent = `${e.target.value.length}/200`;
        });
    }
    
    // Modal close on Escape
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            if (!document.getElementById('sale-modal').classList.contains('hidden')) {
                closeSaleModal();
            }
            if (!document.getElementById('confirm-modal').classList.contains('hidden')) {
                document.getElementById('confirm-modal').classList.add('hidden');
            }
        }
    });
    
    // Prevent form submission
    document.querySelectorAll('input[type="number"]').forEach(input => {
        input.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
            }
        });
    });
}

// ============= UTILITY FUNCTIONS =============
function formatDate(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function formatDateDisplay(dateStr) {
    const date = new Date(dateStr);
    return date.toLocaleDateString('en-US', { 
        month: 'short', 
        day: 'numeric', 
        year: 'numeric' 
    });
}

function formatCurrency(amount, compact = false) {
    if (amount === 0) return 'Rs 0';
    
    if (compact && amount >= 1000) {
        return `Rs ${(amount / 1000).toFixed(1)}k`;
    }
    return `Rs ${amount.toLocaleString('en-PK')}`;
}

function generateUUID() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
        const r = Math.random() * 16 | 0;
        const v = c === 'x' ? r : (r & 0x3 | 0x8);
        return v.toString(16);
    });
}

function showToast(message, type = 'info') {
    const toast = document.getElementById('toast');
    toast.textContent = message;
    toast.className = `toast ${type}`;
    toast.classList.remove('hidden');
    
    setTimeout(() => {
        toast.classList.add('hidden');
    }, 3000);
}

function switchTab(tabName) {
    AppState.currentTab = tabName;
    
    // Hide all tabs
    document.querySelectorAll('.tab-content').forEach(tab => {
        tab.classList.remove('active');
        tab.classList.add('hidden');
    });
    
    // Show selected tab
    const selectedTab = document.getElementById(`${tabName}-tab`);
    selectedTab.classList.remove('hidden');
    selectedTab.classList.add('active');
    
    // Update nav
    document.querySelectorAll('#bottom-nav button').forEach(btn => {
        btn.classList.remove('active');
    });
    document.querySelector(`[data-tab="${tabName}"]`).classList.add('active');
    
    // Render tab content
    renderCurrentTab();
}

function renderCurrentTab() {
    switch(AppState.currentTab) {
        case 'home': renderHome(); break;
        case 'analytics': renderAnalytics(); break;
        case 'calendar': renderCalendar(); break;
        case 'settings': renderSettings(); break;
    }
}

function changeTheme(themeName) {
    AppState.currentTheme = themeName;
    document.documentElement.setAttribute('data-theme', themeName);
    localStorage.setItem('theme', themeName);
    
    // Update theme select
    const themeSelect = document.getElementById('theme-select');
    if (themeSelect) {
        themeSelect.value = themeName;
    }
    
    // Update theme toggle button
    const themeToggle = document.getElementById('theme-toggle');
    if (themeToggle) {
        themeToggle.textContent = themeName === 'dark' ? '☀️' : '🌙';
    }
    
    // Save settings
    saveSettings(AppState.settings);
    
    // Re-render charts with new theme colors
    if (AppState.chartInstances.mini) {
        AppState.chartInstances.mini.destroy();
        renderMiniChart();
    }
    if (AppState.chartInstances.main) {
        AppState.chartInstances.main.destroy();
        renderAnalytics();
    }
}

async function updateTargets() {
    const dailyTarget = parseInt(document.getElementById('daily-target').value) || 0;
    const weeklyTarget = parseInt(document.getElementById('weekly-target').value) || 0;
    const monthlyTarget = parseInt(document.getElementById('monthly-target').value) || 0;
    
    if (dailyTarget < 0 || weeklyTarget < 0 || monthlyTarget < 0) {
        showToast('Targets cannot be negative', 'error');
        return;
    }
    
    AppState.settings.dailyTarget = dailyTarget;
    AppState.settings.weeklyTarget = weeklyTarget;
    AppState.settings.monthlyTarget = monthlyTarget;
    
    await saveSettings(AppState.settings);
    
    // Sync to Firebase if online
    if (AppState.isOnline && window.syncSettingsToFirebase) {
        syncSettingsToFirebase(AppState.settings);
    }
    
    showToast('Targets updated successfully', 'success');
    renderHome();
}

async function exportData() {
    try {
        const data = {
            sales: AppState.salesData,
            settings: AppState.settings,
            exportDate: new Date().toISOString(),
            version: '1.0',
            deviceId: AppState.deviceId
        };
        
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `salespulse-backup-${formatDate(new Date())}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        
        showToast('Data exported successfully', 'success');
    } catch (error) {
        console.error('Error exporting data:', error);
        showToast('Error exporting data', 'error');
    }
}

async function importData(event) {
    const file = event.target.files[0];
    if (!file) return;
    
    const reader = new FileReader();
    reader.onload = async (e) => {
        try {
            const data = JSON.parse(e.target.result);
            
            // Validate data structure
            if (!data.sales || !Array.isArray(data.sales)) {
                throw new Error('Invalid data format');
            }
            
            // Clear existing data
            await clearAllData(false);
            
            // Import sales
            for (const sale of data.sales) {
                await saveSale(sale);
                AppState.salesData.push(sale);
            }
            
            // Import settings if available
            if (data.settings) {
                AppState.settings = { ...AppState.settings, ...data.settings };
                await saveSettings(AppState.settings);
            }
            
            // Sync to Firebase
            if (AppState.isOnline && window.syncAllToFirebase) {
                syncAllToFirebase();
            }
            
            // Reset file input
            event.target.value = '';
            
            renderCurrentTab();
            showToast('Data imported successfully', 'success');
        } catch (error) {
            console.error('Import failed:', error);
            showToast('Import failed: Invalid file format', 'error');
            event.target.value = '';
        }
    };
    reader.readAsText(file);
}

async function clearAllData(confirm = true) {
    if (confirm) {
        const modal = document.getElementById('confirm-modal');
        const message = document.getElementById('confirm-message');
        const cancelBtn = document.getElementById('confirm-cancel');
        const okBtn = document.getElementById('confirm-ok');
        
        message.textContent = 'Are you sure? This will delete ALL sales data permanently.';
        
        // Remove existing listeners
        const newCancelBtn = cancelBtn.cloneNode(true);
        const newOkBtn = okBtn.cloneNode(true);
        cancelBtn.parentNode.replaceChild(newCancelBtn, cancelBtn);
        okBtn.parentNode.replaceChild(newOkBtn, okBtn);
        
        // Add new listeners
        newCancelBtn.addEventListener('click', () => {
            modal.classList.add('hidden');
        });
        
        newOkBtn.addEventListener('click', async () => {
            modal.classList.add('hidden');
            await performClearAllData();
        });
        
        modal.classList.remove('hidden');
        return;
    }
    
    await performClearAllData();
}

async function performClearAllData() {
    try {
        // Clear IndexedDB
        const transaction = db.transaction(['sales'], 'readwrite');
        const store = transaction.objectStore('sales');
        await new Promise((resolve, reject) => {
            const request = store.clear();
            request.onsuccess = () => resolve();
            request.onerror = (event) => reject(event.target.error);
        });
        
        // Clear state
        AppState.salesData = [];
        
        // Clear Firebase (if online)
        if (AppState.isOnline && window.clearFirebaseData) {
            clearFirebaseData();
        }
        
        renderCurrentTab();
        showToast('All data cleared successfully', 'success');
    } catch (error) {
        console.error('Error clearing data:', error);
        showToast('Error clearing data', 'error');
    }
}

function handleOnline() {
    AppState.isOnline = true;
    const syncStatus = document.getElementById('sync-status');
    syncStatus.className = 'sync-status syncing';
    syncStatus.title = 'Syncing...';
    
    // Process sync queue
    if (AppState.syncQueue.length > 0) {
        showToast('Syncing offline data...', 'info');
        AppState.syncQueue.forEach(sale => {
            if (window.syncSaleToFirebase) {
                syncSaleToFirebase(sale);
            }
        });
        AppState.syncQueue = [];
    }
    
    // Full sync
    if (window.syncFromFirebase) {
        syncFromFirebase();
    }
    
    // Update sync status after 2 seconds
    setTimeout(() => {
        syncStatus.className = 'sync-status online';
        syncStatus.title = 'Online';
    }, 2000);
}

function handleOffline() {
    AppState.isOnline = false;
    const syncStatus = document.getElementById('sync-status');
    syncStatus.className = 'sync-status offline';
    syncStatus.title = 'Offline';
    showToast('You are offline. Changes will sync when online.', 'warning');
}

// ============= INITIALIZATION =============
async function init() {
    try {
        // Initialize IndexedDB
        await initDB();
        
        // Load settings
        const savedSettings = await getSettings();
        if (savedSettings) {
            AppState.settings = { ...AppState.settings, ...savedSettings };
        }
        
        // Load theme
        const savedTheme = localStorage.getItem('theme') || 'light';
        changeTheme(savedTheme);
        
        // Load sales data
        AppState.salesData = await getAllSales();
        
        // Initialize Firebase
        if (window.initFirebase) {
            await initFirebase();
        }
        
        // Setup event listeners
        initEventListeners();
        
        // Set max date for date inputs
        const dateInputs = document.querySelectorAll('input[type="date"]');
        dateInputs.forEach(input => {
            input.max = formatDate(new Date());
        });
        
        // Initial render
        renderHome();
        
        // Set online/offline status
        if (navigator.onLine) {
            handleOnline();
        } else {
            handleOffline();
        }
        
        // Show welcome message
        setTimeout(() => {
            if (AppState.salesData.length === 0) {
                showToast('Welcome to SalesPulse! Tap + to add your first sale.', 'info');
            }
        }, 1000);
        
        console.log('SalesPulse initialized successfully');
        
    } catch (error) {
        console.error('Initialization error:', error);
        showToast('Error initializing app', 'error');
    }
}

// Make functions available globally
window.openSaleModal = openSaleModal;
window.closeSaleModal = closeSaleModal;
window.saveSaleFromModal = saveSaleFromModal;
window.editSale = editSale;
window.deleteSaleConfirm = deleteSaleConfirm;
window.switchTab = switchTab;
window.changeTheme = changeTheme;

// Start app when DOM is ready
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}

// Add this code - DON'T DELETE anything, just add at the end:

// ===== INSTALL BUTTON SETUP =====
function setupInstallButton() {
    // Create a button
    const installBtn = document.createElement('button');
    installBtn.id = 'install-button';
    installBtn.innerHTML = '📲 INSTALL APP';
    installBtn.style.cssText = `
        position: fixed;
        bottom: 140px;
        right: 20px;
        background: linear-gradient(135deg, #4f46e5, #0ea5e9);
        color: white;
        border: none;
        padding: 12px 24px;
        border-radius: 24px;
        font-size: 16px;
        font-weight: bold;
        box-shadow: 0 4px 12px rgba(0,0,0,0.3);
        z-index: 1000;
        display: none;
        cursor: pointer;
    `;
    
    // Add button to page
    document.body.appendChild(installBtn);
    
    let installPrompt;
    
    // When browser says app can be installed
    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault(); // Stop auto popup
        installPrompt = e; // Remember this event
        installBtn.style.display = 'block'; // Show our button
        
        // When button clicked
        installBtn.addEventListener('click', async () => {
            // Show real install popup
            installPrompt.prompt();
            
            // Wait for user to choose
            const choice = await installPrompt.userChoice;
            
            if (choice.outcome === 'accepted') {
                console.log('User installed!');
                installBtn.style.display = 'none';
            } else {
                console.log('User said no');
            }
            
            installPrompt = null;
        });
    });
    
    // If app already installed, hide button
    window.addEventListener('appinstalled', () => {
        installBtn.style.display = 'none';
    });
}

// Call the function when page loads
document.addEventListener('DOMContentLoaded', setupInstallButton);

installBtn.style.cssText = `
    position: fixed;
    bottom: 140px;
    right: 20px;
    background: linear-gradient(135deg, #ff6b6b, #ffd93d, #6bcf7f, #4d96ff);
    color: white;
    border: none;
    padding: 14px 28px;
    border-radius: 25px;
    font-size: 17px;
    font-weight: bold;
    box-shadow: 0 6px 20px rgba(0,0,0,0.4);
    z-index: 1000;
    display: none;
    cursor: pointer;
    animation: rainbow 2s infinite;
`;

// Add this animation too:
const style = document.createElement('style');
style.textContent = `
    @keyframes rainbow {
        0% { background: linear-gradient(135deg, #ff6b6b, #ffd93d); }
        25% { background: linear-gradient(135deg, #ffd93d, #6bcf7f); }
        50% { background: linear-gradient(135deg, #6bcf7f, #4d96ff); }
        75% { background: linear-gradient(135deg, #4d96ff, #9d4edd); }
        100% { background: linear-gradient(135deg, #9d4edd, #ff6b6b); }
    }
`;
document.head.appendChild(style);