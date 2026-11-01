const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFile, exec } = require('child_process');

const PORT = process.env.PORT || 3000;
const ROOT_DIR = __dirname;
const DATA_DIR = path.join(ROOT_DIR, 'data');
const PACKAGES_CSV = path.join(DATA_DIR, 'packages.csv');
const LOCATIONS_CSV = path.join(DATA_DIR, 'locations.csv');
const C_EXECUTABLE = (process.platform !== 'win32' && fs.existsSync(path.join(ROOT_DIR, 'warehouse_api')))
    ? path.join(ROOT_DIR, 'warehouse_api')
    : path.join(ROOT_DIR, 'warehouse_api.exe');

// Helper to parse JSON output from C API Bridge
function extractCJson(output) {
    const startTag = '__JSON_OUTPUT_START__';
    const endTag = '__JSON_OUTPUT_END__';
    const startIndex = output.indexOf(startTag);
    const endIndex = output.indexOf(endTag);
    if (startIndex !== -1 && endIndex !== -1) {
        const jsonStr = output.substring(startIndex + startTag.length, endIndex).trim();
        return JSON.parse(jsonStr);
    }
    // Fallback: search for first '{' and last '}'
    const firstBrace = output.indexOf('{');
    const lastBrace = output.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace !== -1) {
        return JSON.parse(output.substring(firstBrace, lastBrace + 1));
    }
    throw new Error('Could not find JSON output from C executable: ' + output);
}

// Execute C binary with arguments
function runCEngine(args) {
    return new Promise((resolve, reject) => {
        execFile(C_EXECUTABLE, args, { cwd: ROOT_DIR }, (error, stdout, stderr) => {
            if (error) {
                // If stdout has the json, still try to parse it
                try {
                    const parsed = extractCJson(stdout);
                    return resolve(parsed);
                } catch (e) {
                    return reject(new Error(stderr || error.message));
                }
            }
            try {
                const parsed = extractCJson(stdout);
                resolve(parsed);
            } catch (err) {
                reject(err);
            }
        });
    });
}

// CSV helpers
function readPackagesCSV() {
    if (!fs.existsSync(PACKAGES_CSV)) return [];
    const content = fs.readFileSync(PACKAGES_CSV, 'utf-8');
    const lines = content.trim().split(/\r?\n/).filter(line => line.trim().length > 0);
    if (lines.length <= 1) return [];
    
    // Skip header line
    return lines.slice(1).map(line => {
        const parts = line.split(',');
        return {
            id: parseInt(parts[0], 10),
            name: parts[1] ? parts[1].trim() : '',
            weight: parseFloat(parts[2]) || 0,
            value: parseFloat(parts[3]) || 0
        };
    }).filter(p => !isNaN(p.id));
}

function writePackagesCSV(packages) {
    let lines = ['id,name,weight,value'];
    packages.forEach(p => {
        lines.push(`${p.id},${p.name},${Number(p.weight).toFixed(2)},${Number(p.value).toFixed(2)}`);
    });
    fs.writeFileSync(PACKAGES_CSV, lines.join('\n') + '\n', 'utf-8');
}

function readLocationsCSV() {
    if (!fs.existsSync(LOCATIONS_CSV)) return [];
    const content = fs.readFileSync(LOCATIONS_CSV, 'utf-8');
    const lines = content.trim().split(/\r?\n/).filter(line => line.trim().length > 0);
    if (lines.length <= 1) return [];
    
    return lines.slice(1).map(line => {
        const parts = line.split(',');
        return {
            id: parseInt(parts[0], 10),
            name: parts.slice(1).join(',').trim()
        };
    }).filter(l => !isNaN(l.id));
}

function writeLocationsCSV(locations) {
    let lines = ['id,name'];
    locations.forEach(l => {
        lines.push(`${l.id},${l.name}`);
    });
    fs.writeFileSync(LOCATIONS_CSV, lines.join('\n') + '\n', 'utf-8');
}

// Helper for reading JSON request body
function parseBody(req) {
    return new Promise((resolve, reject) => {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', () => {
            if (!body) return resolve({});
            try {
                resolve(JSON.parse(body));
            } catch (err) {
                reject(err);
            }
        });
        req.on('error', reject);
    });
}

function sendJson(res, statusCode, data) {
    res.writeHead(statusCode, {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type'
    });
    res.end(JSON.stringify(data));
}

// Static MIME types
const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon'
};

const server = http.createServer(async (req, res) => {
    // CORS Preflight
    if (req.method === 'OPTIONS') {
        res.writeHead(204, {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type'
        });
        return res.end();
    }

    const parsedUrl = new URL(req.url, `http://${req.headers.host}`);
    const pathname = parsedUrl.pathname;

    try {
        // --- API ROUTES ---

        // GET /api/status - Check C backend health and data counts
        if (pathname === '/api/status' && req.method === 'GET') {
            try {
                const cStatus = await runCEngine(['--status']);
                const pkgs = readPackagesCSV();
                const locs = readLocationsCSV();
                return sendJson(res, 200, {
                    ...cStatus,
                    package_count: pkgs.length,
                    location_count: locs.length,
                    c_executable: path.basename(C_EXECUTABLE),
                    server_time: new Date().toISOString()
                });
            } catch (err) {
                return sendJson(res, 500, { success: false, error: 'C Engine error: ' + err.message });
            }
        }

        // GET /api/packages
        if (pathname === '/api/packages' && req.method === 'GET') {
            const pkgs = readPackagesCSV();
            return sendJson(res, 200, { success: true, packages: pkgs });
        }

        // POST /api/packages - Add new package
        if (pathname === '/api/packages' && req.method === 'POST') {
            const data = await parseBody(req);
            if (!data.name || data.weight === undefined || data.value === undefined) {
                return sendJson(res, 400, { success: false, error: 'Name, weight, and value are required.' });
            }
            const weight = parseFloat(data.weight);
            const value = parseFloat(data.value);
            if (weight <= 0 || value < 0) {
                return sendJson(res, 400, { success: false, error: 'Weight must be > 0 and value must be >= 0.' });
            }
            const pkgs = readPackagesCSV();
            let nextId = 1;
            pkgs.forEach(p => { if (p.id >= nextId) nextId = p.id + 1; });
            const newPkg = { id: nextId, name: data.name.trim(), weight, value };
            pkgs.push(newPkg);
            writePackagesCSV(pkgs);
            return sendJson(res, 201, { success: true, package: newPkg });
        }

        // PUT /api/packages/:id - Update package
        const pkgMatch = pathname.match(/^\/api\/packages\/(\d+)$/);
        if (pkgMatch && req.method === 'PUT') {
            const id = parseInt(pkgMatch[1], 10);
            const data = await parseBody(req);
            const pkgs = readPackagesCSV();
            const index = pkgs.findIndex(p => p.id === id);
            if (index === -1) {
                return sendJson(res, 404, { success: false, error: 'Package ID not found.' });
            }
            if (data.weight !== undefined && parseFloat(data.weight) <= 0) {
                return sendJson(res, 400, { success: false, error: 'Weight must be greater than 0.' });
            }
            if (data.value !== undefined && parseFloat(data.value) < 0) {
                return sendJson(res, 400, { success: false, error: 'Value must be >= 0.' });
            }
            if (data.name) pkgs[index].name = data.name.trim();
            if (data.weight !== undefined) pkgs[index].weight = parseFloat(data.weight);
            if (data.value !== undefined) pkgs[index].value = parseFloat(data.value);
            writePackagesCSV(pkgs);
            return sendJson(res, 200, { success: true, package: pkgs[index] });
        }

        // DELETE /api/packages/:id - Delete package
        if (pkgMatch && req.method === 'DELETE') {
            const id = parseInt(pkgMatch[1], 10);
            let pkgs = readPackagesCSV();
            const initialLen = pkgs.length;
            pkgs = pkgs.filter(p => p.id !== id);
            if (pkgs.length === initialLen) {
                return sendJson(res, 404, { success: false, error: 'Package ID not found.' });
            }
            writePackagesCSV(pkgs);
            return sendJson(res, 200, { success: true, message: `Package ${id} deleted.` });
        }

        // GET /api/locations
        if (pathname === '/api/locations' && req.method === 'GET') {
            const locs = readLocationsCSV();
            return sendJson(res, 200, { success: true, locations: locs });
        }

        // POST /api/locations
        if (pathname === '/api/locations' && req.method === 'POST') {
            const data = await parseBody(req);
            if (!data.name || !data.name.trim()) {
                return sendJson(res, 400, { success: false, error: 'Location name is required.' });
            }
            const locs = readLocationsCSV();
            let nextId = 1;
            locs.forEach(l => { if (l.id >= nextId) nextId = l.id + 1; });
            const newLoc = { id: nextId, name: data.name.trim() };
            locs.push(newLoc);
            writeLocationsCSV(locs);
            return sendJson(res, 201, { success: true, location: newLoc });
        }

        // PUT /api/locations/:id
        const locMatch = pathname.match(/^\/api\/locations\/(\d+)$/);
        if (locMatch && req.method === 'PUT') {
            const id = parseInt(locMatch[1], 10);
            const data = await parseBody(req);
            const locs = readLocationsCSV();
            const index = locs.findIndex(l => l.id === id);
            if (index === -1) {
                return sendJson(res, 404, { success: false, error: 'Location ID not found.' });
            }
            if (data.name) locs[index].name = data.name.trim();
            writeLocationsCSV(locs);
            return sendJson(res, 200, { success: true, location: locs[index] });
        }

        // DELETE /api/locations/:id
        if (locMatch && req.method === 'DELETE') {
            const id = parseInt(locMatch[1], 10);
            let locs = readLocationsCSV();
            const initialLen = locs.length;
            locs = locs.filter(l => l.id !== id);
            if (locs.length === initialLen) {
                return sendJson(res, 404, { success: false, error: 'Location ID not found.' });
            }
            writeLocationsCSV(locs);
            return sendJson(res, 200, { success: true, message: `Location ${id} deleted.` });
        }

        // POST /api/optimize/knapsack - Invokes C solve_knapsack
        if (pathname === '/api/optimize/knapsack' && req.method === 'POST') {
            const data = await parseBody(req);
            const capacity = parseFloat(data.capacity) || 15.0;
            const startTime = Date.now();
            const result = await runCEngine(['--knapsack', capacity.toString()]);
            result.execution_time_ms = Date.now() - startTime;
            return sendJson(res, 200, result);
        }

        // POST /api/optimize/branch-bound - Invokes C solve_branch_bound
        if (pathname === '/api/optimize/branch-bound' && req.method === 'POST') {
            const data = await parseBody(req);
            const capacity = parseFloat(data.capacity) || 15.0;
            const startTime = Date.now();
            const result = await runCEngine(['--branch-bound', capacity.toString()]);
            result.execution_time_ms = Date.now() - startTime;
            return sendJson(res, 200, result);
        }

        // POST /api/optimize/compare - Invokes C algorithm_comparison
        if (pathname === '/api/optimize/compare' && req.method === 'POST') {
            const data = await parseBody(req);
            const capacity = parseFloat(data.capacity) || 15.0;
            const startTime = Date.now();
            const result = await runCEngine(['--compare', capacity.toString()]);
            result.execution_time_ms = Date.now() - startTime;
            return sendJson(res, 200, result);
        }

        // POST /api/optimize/tsp - Invokes C solve_tsp
        if (pathname === '/api/optimize/tsp' && req.method === 'POST') {
            const data = await parseBody(req);
            const args = ['--tsp'];
            if (data.location_count) {
                args.push(data.location_count.toString());
                if (Array.isArray(data.matrix)) {
                    // Flatten matrix
                    for (let row of data.matrix) {
                        for (let val of row) {
                            args.push(parseInt(val, 10).toString());
                        }
                    }
                }
            }
            const startTime = Date.now();
            const result = await runCEngine(args);
            result.execution_time_ms = Date.now() - startTime;
            return sendJson(res, 200, result);
        }

        // --- STATIC FILE SERVING (frontend directory) ---
        let relativePath = pathname === '/' ? '/index.html' : pathname;
        let filePath = path.join(ROOT_DIR, 'frontend', relativePath);

        // Security check
        if (!filePath.startsWith(path.join(ROOT_DIR, 'frontend'))) {
            res.writeHead(403);
            return res.end('Access Denied');
        }

        if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
            const ext = path.extname(filePath).toLowerCase();
            const contentType = MIME_TYPES[ext] || 'application/octet-stream';
            res.writeHead(200, { 
                'Content-Type': contentType,
                'Cache-Control': 'no-cache, no-store, must-revalidate'
            });
            fs.createReadStream(filePath).pipe(res);
            return;
        }

        // 404 for unmatched
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Not Found');

    } catch (err) {
        console.error('Server error:', err);
        return sendJson(res, 500, { success: false, error: err.message });
    }
});

server.listen(PORT, () => {
    console.log(`======================================================`);
    console.log(`  WAREHOUSE OPTIMIZER FULLSTACK SERVER ACTIVE`);
    console.log(`  - Local Dashboard: http://localhost:${PORT}`);
    console.log(`  - Connected C Core: ${C_EXECUTABLE}`);
    console.log(`  - Data Source: ${DATA_DIR}`);
    console.log(`======================================================`);
});
