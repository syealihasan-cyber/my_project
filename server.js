const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const path = require('path');
const cors = require('cors');
const fs = require('fs');
const helmet = require('helmet');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
const morgan = require('morgan');
const sqlite3 = require('sqlite3').verbose();

require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;


app.use(helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false
}));

app.use(compression());
app.use(morgan('combined'));

app.use(cors({
    origin: 'http://localhost:3000',
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
}));

const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 1000,
    message: { error: 'Too many requests, please try again later.' }
});
app.use('/api/', limiter);

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

app.use(session({
    secret: process.env.SESSION_SECRET || 'your-super-secret-key-change-this-in-production-2024',
    resave: false,
    saveUninitialized: false,
    cookie: { 
        secure: process.env.NODE_ENV === 'production',
        maxAge: 24 * 60 * 60 * 1000,
        httpOnly: true,
        sameSite: 'lax'
    }
}));


const dirs = ['data', 'uploads', 'temp', 'backups', 'logs', 'public', 'public/js', 'public/css', 'public/uploads'];
dirs.forEach(dir => {
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
        console.log(`✅ Created ${dir} directory`);
    }
});


const db = new sqlite3.Database('./data/database.sqlite');


const dbRun = (sql, params = []) => {
    return new Promise((resolve, reject) => {
        db.run(sql, params, function(err) {
            if (err) {
                console.error('Database error:', err);
                reject(err);
            } else {
                resolve({ lastID: this.lastID, changes: this.changes });
            }
        });
    });
};

const dbGet = (sql, params = []) => {
    return new Promise((resolve, reject) => {
        db.get(sql, params, (err, result) => {
            if (err) reject(err);
            else resolve(result);
        });
    });
};

const dbAll = (sql, params = []) => {
    return new Promise((resolve, reject) => {
        db.all(sql, params, (err, rows) => {
            if (err) reject(err);
            else resolve(rows);
        });
    });
};


db.serialize(() => {
    // Users table with ON DELETE CASCADE for related tables
    db.run(`CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT UNIQUE NOT NULL,
        email TEXT UNIQUE NOT NULL,
        password TEXT NOT NULL,
        role TEXT DEFAULT 'student',
        is_active INTEGER DEFAULT 1,
        is_blocked INTEGER DEFAULT 0,
        blocked_at TEXT,
        block_reason TEXT,
        created_by_admin INTEGER DEFAULT 0,
        created_at TEXT,
        updated_at TEXT,
        last_login TEXT,
        total_logins INTEGER DEFAULT 0,
        profile_pic TEXT
    )`);

    // Videos table
    db.run(`CREATE TABLE IF NOT EXISTS videos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        filename TEXT UNIQUE NOT NULL,
        title TEXT NOT NULL,
        description TEXT,
        size INTEGER,
        uploaded_by INTEGER,
        uploaded_at TEXT,
        duration TEXT,
        views INTEGER DEFAULT 0,
        FOREIGN KEY (uploaded_by) REFERENCES users (id) ON DELETE SET NULL
    )`);

    // Video progress table - with ON DELETE CASCADE
    db.run(`CREATE TABLE IF NOT EXISTS video_progress (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        video_id INTEGER NOT NULL,
        completed INTEGER DEFAULT 0,
        watched_at TEXT,
        watch_time INTEGER DEFAULT 0,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
        FOREIGN KEY (video_id) REFERENCES videos (id) ON DELETE CASCADE,
        UNIQUE(user_id, video_id)
    )`);

    // Login activities table - with ON DELETE CASCADE
    db.run(`CREATE TABLE IF NOT EXISTS login_activities (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        login_time TEXT,
        ip_address TEXT,
        user_agent TEXT,
        device_info TEXT,
        location TEXT,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
    )`);

    console.log('✅ Database tables initialized');
});

const isAuthenticated = (req, res, next) => {
    if (req.session.userId) {
        next();
    } else {
        res.status(401).json({ error: 'Not authenticated' });
    }
};

const isAdmin = async (req, res, next) => {
    if (!req.session.userId) {
        return res.status(401).json({ error: 'Not authenticated' });
    }
    
    try {
        const user = await dbGet('SELECT role FROM users WHERE id = ?', [req.session.userId]);
        if (user && user.role === 'admin') {
            next();
        } else {
            res.status(403).json({ error: 'Admin access required' });
        }
    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
};

app.get('/api/admin/fix-database', async (req, res) => {
    try {
        console.log('🔧 Running database fix...');
        
        const tableInfo = await new Promise((resolve, reject) => {
            db.all("PRAGMA table_info(users)", (err, rows) => {
                if (err) reject(err);
                else resolve(rows);
            });
        });
        
        const columnNames = tableInfo.map(col => col.name);
        console.log('Current columns:', columnNames);
        
        const fixes = [];
        
        if (!columnNames.includes('is_blocked')) {
            await dbRun("ALTER TABLE users ADD COLUMN is_blocked INTEGER DEFAULT 0");
            fixes.push('is_blocked');
        }
        if (!columnNames.includes('block_reason')) {
            await dbRun("ALTER TABLE users ADD COLUMN block_reason TEXT");
            fixes.push('block_reason');
        }
        if (!columnNames.includes('blocked_at')) {
            await dbRun("ALTER TABLE users ADD COLUMN blocked_at TEXT");
            fixes.push('blocked_at');
        }
        if (!columnNames.includes('last_login')) {
            await dbRun("ALTER TABLE users ADD COLUMN last_login TEXT");
            fixes.push('last_login');
        }
        if (!columnNames.includes('total_logins')) {
            await dbRun("ALTER TABLE users ADD COLUMN total_logins INTEGER DEFAULT 0");
            fixes.push('total_logins');
        }
        if (!columnNames.includes('updated_at')) {
            await dbRun("ALTER TABLE users ADD COLUMN updated_at TEXT");
            fixes.push('updated_at');
        }
        
        if (fixes.length > 0) {
            console.log(`✅ Added columns: ${fixes.join(', ')}`);
        } else {
            console.log('✅ All columns already exist');
        }
        
        res.json({ success: true, message: 'Database fixed successfully', fixes });
    } catch (error) {
        console.error('Database fix error:', error);
        res.status(500).json({ error: error.message });
    }
});

app.get('/api/setup', async (req, res) => {
    try {
        const admin = await dbGet('SELECT * FROM users WHERE name = ?', ['xnoctive']);
        
        if (!admin) {
            // Create admin user
            const hashedPassword = await bcrypt.hash('syedalihassan#123', 10);
            await dbRun(
                'INSERT INTO users (name, email, password, role, is_active, is_blocked, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
                ['xnoctive', 'admin@lms.local', hashedPassword, 'admin', 1, 0, new Date().toISOString()]
            );
            console.log('✅ Admin user created');
            
            // Create sample student
            const studentPassword = await bcrypt.hash('student123', 10);
            await dbRun(
                'INSERT INTO users (name, email, password, role, is_active, is_blocked, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
                ['student1', 'student1@lms.local', studentPassword, 'student', 1, 0, new Date().toISOString()]
            );
            console.log('✅ Student user created');
            
            res.json({ success: true, message: 'Initial setup completed' });
        } else {
            console.log('✅ Users already exist in database');
            res.json({ success: true, message: 'System already setup' });
        }
    } catch (error) {
        console.error('Setup error:', error);
        res.status(500).json({ error: 'Setup failed' });
    }
});

(async function initializeDatabase() {
    try {
        console.log('🔄 Checking database setup...');
        
        await new Promise((resolve) => {
            db.all("PRAGMA table_info(users)", (err, rows) => {
                if (err) {
                    console.error('Error checking table:', err);
                    resolve();
                    return;
                }
                
                const columnNames = rows.map(col => col.name);
                
                const runAlter = async () => {
                    if (!columnNames.includes('is_blocked')) {
                        await dbRun("ALTER TABLE users ADD COLUMN is_blocked INTEGER DEFAULT 0");
                        console.log('✅ Added is_blocked column');
                    }
                    if (!columnNames.includes('block_reason')) {
                        await dbRun("ALTER TABLE users ADD COLUMN block_reason TEXT");
                        console.log('✅ Added block_reason column');
                    }
                    if (!columnNames.includes('blocked_at')) {
                        await dbRun("ALTER TABLE users ADD COLUMN blocked_at TEXT");
                        console.log('✅ Added blocked_at column');
                    }
                    if (!columnNames.includes('last_login')) {
                        await dbRun("ALTER TABLE users ADD COLUMN last_login TEXT");
                        console.log('✅ Added last_login column');
                    }
                    if (!columnNames.includes('total_logins')) {
                        await dbRun("ALTER TABLE users ADD COLUMN total_logins INTEGER DEFAULT 0");
                        console.log('✅ Added total_logins column');
                    }
                    if (!columnNames.includes('updated_at')) {
                        await dbRun("ALTER TABLE users ADD COLUMN updated_at TEXT");
                        console.log('✅ Added updated_at column');
                    }
                };
                
                runAlter().then(() => resolve());
            });
        });
        
        const admin = await dbGet('SELECT * FROM users WHERE name = ?', ['xnoctive']);
        
        if (!admin) {
            console.log('🔄 Running initial setup...');
            const hashedPassword = await bcrypt.hash('syedalihassan#123', 10);
            await dbRun(
                'INSERT INTO users (name, email, password, role, is_active, is_blocked, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
                ['xnoctive', 'admin@lms.local', hashedPassword, 'admin', 1, 0, new Date().toISOString()]
            );
            
            const studentPassword = await bcrypt.hash('student123', 10);
            await dbRun(
                'INSERT INTO users (name, email, password, role, is_active, is_blocked, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
                ['student1', 'student1@lms.local', studentPassword, 'student', 1, 0, new Date().toISOString()]
            );
            console.log('✅ Admin and student users created');
        } else {
            console.log('✅ Users already exist in database');
            
            // Verify users
            const users = await dbAll('SELECT id, name, role, is_blocked FROM users');
            console.log('📊 Users in database:');
            users.forEach(user => {
                console.log(`   - ${user.name} (${user.role}) - Blocked: ${user.is_blocked ? 'Yes' : 'No'}`);
            });
        }
    } catch (error) {
        console.error('Database initialization error:', error);
    }
})();

app.get('/api/debug/users', async (req, res) => {
    try {
        const users = await dbAll('SELECT id, name, email, role, is_active, is_blocked, created_at FROM users');
        res.json(users);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.post('/api/login', async (req, res) => {
    try {
        const { username, password } = req.body;
        
        if (!username || !password) {
            return res.status(400).json({ error: 'Username and password required' });
        }

        console.log(`Login attempt for username: ${username}`);

        let user = await dbGet('SELECT * FROM users WHERE name = ?', [username]);

        if (!user) {
            user = await dbGet('SELECT * FROM users WHERE email = ?', [username]);
        }

        if (!user) {
            console.log(`User not found: ${username}`);
            return res.status(401).json({ error: 'Invalid credentials' });
        }

        const passwordMatch = await bcrypt.compare(password, user.password);
        if (!passwordMatch) {
            console.log(`Invalid password for: ${username}`);
            return res.status(401).json({ error: 'Invalid credentials' });
        }

        if (!user.is_active) {
            console.log(`Account deactivated: ${username}`);
            return res.status(403).json({ error: 'Account deactivated. Contact admin.' });
        }

        if (user.is_blocked) {
            console.log(`Account blocked: ${username}`);
            return res.status(403).json({ 
                error: 'Account blocked',
                reason: user.block_reason || 'No reason provided'
            });
        }

        const userAgent = req.headers['user-agent'] || '';
        let deviceInfo = 'Unknown';
        if (userAgent.includes('Mobile')) deviceInfo = 'Mobile';
        else if (userAgent.includes('Tablet')) deviceInfo = 'Tablet';
        else if (userAgent.includes('Windows')) deviceInfo = 'Windows PC';
        else if (userAgent.includes('Mac')) deviceInfo = 'Mac';
        else if (userAgent.includes('Linux')) deviceInfo = 'Linux';

        await dbRun(
            'INSERT INTO login_activities (user_id, login_time, ip_address, user_agent, device_info) VALUES (?, ?, ?, ?, ?)',
            [user.id, new Date().toISOString(), req.ip, userAgent, deviceInfo]
        );

        await dbRun(
            'UPDATE users SET last_login = ?, total_logins = COALESCE(total_logins, 0) + 1 WHERE id = ?',
            [new Date().toISOString(), user.id]
        );

        req.session.userId = user.id;
        req.session.username = user.name;
        req.session.isAdmin = user.role === 'admin';

        console.log(`✅ Login successful: ${user.name} (${user.role})`);

        res.json({
            success: true,
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                role: user.role
            }
        });
    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ error: 'Server error during login' });
    }
});

app.post('/api/logout', (req, res) => {
    req.session.destroy();
    res.json({ success: true });
});

app.get('/api/me', async (req, res) => {
    if (!req.session.userId) return res.json({ user: null });
    
    try {
        const user = await dbGet(
            'SELECT id, name, email, role, is_active, is_blocked, created_at, last_login, total_logins FROM users WHERE id = ?', 
            [req.session.userId]
        );
        res.json({ user });
    } catch (error) {
        res.status(500).json({ error: 'Server error' });
    }
});

const videoStorage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, './uploads/');
    },
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        const ext = path.extname(file.originalname);
        cb(null, uniqueSuffix + ext);
    }
});

const upload = multer({
    storage: videoStorage,
    limits: { fileSize: 500 * 1024 * 1024 }, // 500MB
    fileFilter: (req, file, cb) => {
        const allowedTypes = /mp4|webm|ogg|mov|avi|mkv/;
        const ext = path.extname(file.originalname).toLowerCase().substring(1);
        if (allowedTypes.test(ext)) {
            cb(null, true);
        } else {
            cb(new Error('Invalid file type. Only video files are allowed.'));
        }
    }
});

const backupStorage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, './temp/');
    },
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, 'backup-' + uniqueSuffix + '.db');
    }
});

const uploadBackup = multer({
    storage: backupStorage,
    limits: { fileSize: 100 * 1024 * 1024 }, // 100MB
    fileFilter: (req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase();
        if (ext === '.db') {
            cb(null, true);
        } else {
            cb(new Error('Invalid file type. Only .db files are allowed for backup.'));
        }
    }
});

app.get('/api/videos', async (req, res) => {
    try {
        const videos = await dbAll(`
            SELECT v.*, 
                   COUNT(vp.id) as total_watches,
                   (SELECT completed FROM video_progress WHERE user_id = ? AND video_id = v.id) as watched
            FROM videos v
            LEFT JOIN video_progress vp ON v.id = vp.video_id
            GROUP BY v.id
            ORDER BY v.uploaded_at DESC
        `, [req.session.userId || 0]);
        
        res.json(videos);
    } catch (error) {
        console.error('Error loading videos:', error);
        res.status(500).json({ error: 'Failed to load videos' });
    }
});

app.post('/api/videos/:videoId/watch', isAuthenticated, async (req, res) => {
    try {
        const videoId = req.params.videoId;
        
        const existing = await dbGet(
            'SELECT * FROM video_progress WHERE user_id = ? AND video_id = ?',
            [req.session.userId, videoId]
        );

        if (existing) {
            await dbRun(
                'UPDATE video_progress SET completed = 1, watched_at = ? WHERE id = ?',
                [new Date().toISOString(), existing.id]
            );
        } else {
            await dbRun(
                'INSERT INTO video_progress (user_id, video_id, completed, watched_at) VALUES (?, ?, ?, ?)',
                [req.session.userId, videoId, 1, new Date().toISOString()]
            );
        }

        await dbRun('UPDATE videos SET views = COALESCE(views, 0) + 1 WHERE id = ?', [videoId]);

        res.json({ success: true });
    } catch (error) {
        console.error('Error marking video watched:', error);
        res.status(500).json({ error: 'Failed to mark video' });
    }
});

app.get('/api/admin/stats', isAdmin, async (req, res) => {
    try {
        const users = await dbAll('SELECT * FROM users');
        const videos = await dbAll('SELECT * FROM videos');
        const activities = await dbAll('SELECT * FROM login_activities ORDER BY login_time DESC LIMIT 100');
        
        const today = new Date().toDateString();
        const todayLogins = activities.filter(a => new Date(a.login_time).toDateString() === today).length;
        
        const totalWatches = await dbGet('SELECT COUNT(*) as count FROM video_progress WHERE completed = 1');
        
        res.json({
            totalUsers: users.length,
            activeStudents: users.filter(u => u.role === 'student' && u.is_active && !u.is_blocked).length,
            totalVideos: videos.length,
            todayLogins: todayLogins,
            blockedStudents: users.filter(u => u.role === 'student' && u.is_blocked).length,
            totalAdmins: users.filter(u => u.role === 'admin').length,
            totalViews: videos.reduce((sum, v) => sum + (v.views || 0), 0),
            totalCompletions: totalWatches.count
        });
    } catch (error) {
        console.error('Error loading stats:', error);
        res.status(500).json({ error: 'Failed to load stats' });
    }
});

app.get('/api/admin/users', isAdmin, async (req, res) => {
    try {
        const users = await dbAll(`
            SELECT u.*, 
                   COUNT(DISTINCT vp.id) as videos_watched,
                   (SELECT COUNT(*) FROM login_activities WHERE user_id = u.id) as login_count,
                   (SELECT login_time FROM login_activities WHERE user_id = u.id ORDER BY login_time DESC LIMIT 1) as last_login,
                   (SELECT device_info FROM login_activities WHERE user_id = u.id ORDER BY login_time DESC LIMIT 1) as last_device
            FROM users u
            LEFT JOIN video_progress vp ON u.id = vp.user_id AND vp.completed = 1
            GROUP BY u.id
            ORDER BY u.created_at DESC
        `);
        res.json(users);
    } catch (error) {
        console.error('Error loading users:', error);
        res.status(500).json({ error: 'Failed to load users' });
    }
});

app.get('/api/admin/users/:id', isAdmin, async (req, res) => {
    try {
        const userId = req.params.id;
        
        const user = await dbGet(`
            SELECT u.*, 
                   COUNT(DISTINCT vp.id) as videos_watched,
                   (SELECT COUNT(*) FROM login_activities WHERE user_id = u.id) as login_count
            FROM users u
            LEFT JOIN video_progress vp ON u.id = vp.user_id AND vp.completed = 1
            WHERE u.id = ?
            GROUP BY u.id
        `, [userId]);

        const loginHistory = await dbAll(`
            SELECT * FROM login_activities 
            WHERE user_id = ? 
            ORDER BY login_time DESC 
            LIMIT 50
        `, [userId]);

        const videoProgress = await dbAll(`
            SELECT v.*, vp.completed, vp.watched_at
            FROM videos v
            LEFT JOIN video_progress vp ON v.id = vp.video_id AND vp.user_id = ?
            ORDER BY v.uploaded_at DESC
        `, [userId]);

        res.json({ user, loginHistory, videoProgress });
    } catch (error) {
        console.error('Error loading user details:', error);
        res.status(500).json({ error: 'Failed to load user details' });
    }
});

app.post('/api/admin/users', isAdmin, async (req, res) => {
    try {
        const { name, email, role, password } = req.body;
        
        if (!name || !email || !password) {
            return res.status(400).json({ error: 'All fields are required' });
        }
        
        if (password.length < 6) {
            return res.status(400).json({ error: 'Password must be at least 6 characters' });
        }
        
        const existing = await dbGet('SELECT id FROM users WHERE name = ? OR email = ?', [name, email]);
        if (existing) {
            return res.status(400).json({ error: 'Username or email already exists' });
        }
        
        const hashedPassword = await bcrypt.hash(password, 10);
        await dbRun(
            'INSERT INTO users (name, email, password, role, is_active, is_blocked, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [name, email, hashedPassword, role || 'student', 1, 0, new Date().toISOString()]
        );
        
        res.json({ success: true, message: 'User created successfully' });
    } catch (error) {
        console.error('Error creating user:', error);
        res.status(500).json({ error: 'Failed to create user' });
    }
});

app.put('/api/admin/users/:id', isAdmin, async (req, res) => {
    try {
        const { name, email, role, is_active, is_blocked, block_reason } = req.body;
        const userId = req.params.id;
        
        const user = await dbGet('SELECT * FROM users WHERE id = ?', [userId]);
        if (!user) {
            return res.status(404).json({ error: 'User not found' });
        }
        
        if (user.name === 'xnoctive' && name !== 'xnoctive') {
            return res.status(403).json({ error: 'Cannot modify main admin username' });
        }

        await dbRun(
            `UPDATE users SET 
                name = ?, 
                email = ?, 
                role = ?, 
                is_active = ?, 
                is_blocked = ?, 
                block_reason = ?, 
                blocked_at = ?,
                updated_at = ? 
             WHERE id = ?`,
            [
                name, 
                email, 
                role, 
                is_active ? 1 : 0, 
                is_blocked ? 1 : 0, 
                is_blocked ? block_reason : null, 
                is_blocked ? new Date().toISOString() : null,
                new Date().toISOString(), 
                userId
            ]
        );
        
        res.json({ success: true, message: 'User updated successfully' });
    } catch (error) {
        console.error('Error updating user:', error);
        res.status(500).json({ error: 'Failed to update user' });
    }
});

app.post('/api/admin/users/:id/reset-password', isAdmin, async (req, res) => {
    try {
        const userId = req.params.id;
        
        const user = await dbGet('SELECT * FROM users WHERE id = ?', [userId]);
        if (!user) {
            return res.status(404).json({ error: 'User not found' });
        }
        
        if (user.name === 'xnoctive') {
            return res.status(403).json({ error: 'Cannot reset main admin password' });
        }

        const charset = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$';
        let newPassword = '';
        for (let i = 0; i < 8; i++) {
            newPassword += charset[Math.floor(Math.random() * charset.length)];
        }

        const hashedPassword = await bcrypt.hash(newPassword, 10);
        await dbRun('UPDATE users SET password = ?, updated_at = ? WHERE id = ?', 
            [hashedPassword, new Date().toISOString(), userId]);

        res.json({ 
            success: true, 
            message: 'Password reset successfully',
            newPassword: newPassword,
            username: user.name
        });
    } catch (error) {
        console.error('Error resetting password:', error);
        res.status(500).json({ error: 'Failed to reset password' });
    }
});

app.delete('/api/admin/users/:id', isAdmin, async (req, res) => {
    try {
        const userId = req.params.id;
        
        console.log(`🗑️ Attempting to delete user ID: ${userId}`);
        
        // First check if user exists
        const user = await dbGet('SELECT * FROM users WHERE id = ?', [userId]);
        
        if (!user) {
            console.log(`❌ User not found with ID: ${userId}`);
            return res.status(404).json({ error: 'User not found' });
        }
        
        // Prevent deletion of main admin
        if (user.name === 'xnoctive') {
            console.log(`❌ Cannot delete main admin: ${user.name}`);
            return res.status(403).json({ error: 'Cannot delete main admin account' });
        }

        console.log(`📊 User to delete:`, {
            id: user.id,
            name: user.name,
            role: user.role
        });

        await Promise.all([
            dbRun('DELETE FROM login_activities WHERE user_id = ?', [userId]),
            dbRun('DELETE FROM video_progress WHERE user_id = ?', [userId])
        ]);

        console.log(`✅ Related records deleted for user ${userId}`);

        const result = await dbRun('DELETE FROM users WHERE id = ?', [userId]);
        
        console.log(`✅ Delete result:`, result);

        if (result.changes === 0) {
            return res.status(404).json({ error: 'User not found or already deleted' });
        }

        console.log(`✅ User ${userId} (${user.name}) deleted successfully by admin ${req.session.userId}`);

        res.json({ 
            success: true, 
            message: 'User deleted successfully',
            userId: userId
        });
        
    } catch (error) {
        console.error('❌ Delete error:', error);
        res.status(500).json({ 
            error: 'Failed to delete user: ' + error.message,
            details: error.stack
        });
    }
});

app.get('/api/admin/students', isAdmin, async (req, res) => {
    try {
        const students = await dbAll(`
            SELECT u.*, 
                   COUNT(DISTINCT vp.id) as videos_watched,
                   (SELECT COUNT(*) FROM login_activities WHERE user_id = u.id) as total_logins,
                   (SELECT login_time FROM login_activities WHERE user_id = u.id ORDER BY login_time DESC LIMIT 1) as last_login,
                   (SELECT COUNT(*) FROM login_activities WHERE user_id = u.id AND date(login_time) = date('now')) as today_logins,
                   (SELECT device_info FROM login_activities WHERE user_id = u.id ORDER BY login_time DESC LIMIT 1) as last_device
            FROM users u
            LEFT JOIN video_progress vp ON u.id = vp.user_id AND vp.completed = 1
            WHERE u.role = 'student'
            GROUP BY u.id
            ORDER BY u.created_at DESC
        `);
        res.json(students);
    } catch (error) {
        console.error('Error loading students:', error);
        res.status(500).json({ error: 'Failed to load students' });
    }
});

app.post('/api/admin/students/:id/block', isAdmin, async (req, res) => {
    try {
        const { reason } = req.body;
        if (!reason) {
            return res.status(400).json({ error: 'Block reason is required' });
        }
        
        const result = await dbRun(
            'UPDATE users SET is_blocked = 1, blocked_at = ?, block_reason = ? WHERE id = ? AND role = ?',
            [new Date().toISOString(), reason, req.params.id, 'student']
        );
        
        if (result.changes === 0) {
            return res.status(404).json({ error: 'Student not found' });
        }
        
        res.json({ success: true, message: 'Student blocked successfully' });
    } catch (error) {
        console.error('Error blocking student:', error);
        res.status(500).json({ error: 'Failed to block student' });
    }
});

app.post('/api/admin/students/:id/unblock', isAdmin, async (req, res) => {
    try {
        const studentId = req.params.id;
        
        console.log(`🔓 Attempting to unblock student ID: ${studentId}`);
        
        const user = await dbGet('SELECT * FROM users WHERE id = ?', [studentId]);
        
        if (!user) {
            console.log(`❌ Student not found with ID: ${studentId}`);
            return res.status(404).json({ error: 'Student not found' });
        }
        
        console.log(`📊 Current user status:`, {
            id: user.id,
            name: user.name,
            role: user.role,
            is_blocked: user.is_blocked
        });
        
        const result = await dbRun(
            'UPDATE users SET is_blocked = 0, blocked_at = NULL, block_reason = NULL, updated_at = ? WHERE id = ?',
            [new Date().toISOString(), studentId]
        );
        
        console.log(`✅ Update result:`, result);
        
        if (result.changes === 0) {
            console.log(`⚠️ No changes made for student ID: ${studentId}`);
            return res.status(404).json({ error: 'Student not found or no changes needed' });
        }
        
        const updatedUser = await dbGet('SELECT * FROM users WHERE id = ?', [studentId]);
        console.log(`✅ Student after unblock:`, {
            id: updatedUser.id,
            name: updatedUser.name,
            is_blocked: updatedUser.is_blocked,
            block_reason: updatedUser.block_reason
        });
        
        console.log(`✅ Student ${studentId} (${user.name}) unblocked by admin ${req.session.userId}`);
        
        res.json({ 
            success: true, 
            message: 'Student unblocked successfully',
            user: {
                id: updatedUser.id,
                name: updatedUser.name,
                is_blocked: updatedUser.is_blocked
            }
        });
        
    } catch (error) {
        console.error('❌ Unblock error:', error);
        res.status(500).json({ 
            error: 'Failed to unblock student: ' + error.message,
            details: error.stack
        });
    }
});

app.get('/api/admin/students/:id/progress', isAdmin, async (req, res) => {
    try {
        const studentId = req.params.id;
        
        const student = await dbGet('SELECT * FROM users WHERE id = ? AND role = ?', [studentId, 'student']);
        if (!student) {
            return res.status(404).json({ error: 'Student not found' });
        }

        const videos = await dbAll(`
            SELECT v.*, 
                   vp.completed, 
                   vp.watched_at
            FROM videos v
            LEFT JOIN video_progress vp ON v.id = vp.video_id AND vp.user_id = ?
            ORDER BY v.uploaded_at DESC
        `, [studentId]);

        const loginHistory = await dbAll(`
            SELECT * FROM login_activities 
            WHERE user_id = ? 
            ORDER BY login_time DESC 
            LIMIT 50
        `, [studentId]);

        const stats = {
            totalVideos: videos.length,
            completedVideos: videos.filter(v => v.completed).length,
            completionRate: videos.length > 0 ? Math.round((videos.filter(v => v.completed).length / videos.length) * 100) : 0,
            totalLogins: loginHistory.length,
            lastLogin: loginHistory[0]?.login_time || null,
            memberSince: student.created_at
        };

        res.json({ student, videos, loginHistory, stats });
    } catch (error) {
        console.error('Error loading student progress:', error);
        res.status(500).json({ error: 'Failed to load student progress' });
    }
});

// ==================== BACKUP ROUTES ====================
app.post('/api/admin/backup', isAdmin, async (req, res) => {
    try {
        const backupDir = './backups';
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
        const backupFile = `${backupDir}/backup-${timestamp}.db`;
        
        fs.copyFileSync('./data/database.sqlite', backupFile);
        
        const stats = fs.statSync(backupFile);
        res.json({
            success: true,
            file: `backup-${timestamp}.db`,
            size: formatFileSize(stats.size),
            created: new Date().toISOString(),
            message: 'Backup created successfully'
        });
    } catch (error) {
        console.error('Error creating backup:', error);
        res.status(500).json({ error: 'Failed to create backup' });
    }
});

app.post('/api/admin/upload-backup', isAdmin, uploadBackup.single('backup'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: 'No backup file uploaded' });
        }

        const backupPath = req.file.path;
        const newBackupPath = path.join('./backups', req.file.filename);
        
        fs.renameSync(backupPath, newBackupPath);

        const stats = fs.statSync(newBackupPath);
        res.json({ 
            success: true, 
            message: 'Backup uploaded successfully',
            filename: req.file.filename,
            size: formatFileSize(stats.size)
        });
    } catch (error) {
        console.error('Error uploading backup:', error);
        res.status(500).json({ error: 'Failed to upload backup' });
    }
});

app.get('/api/admin/backups', isAdmin, (req, res) => {
    try {
        const backupDir = './backups';
        if (!fs.existsSync(backupDir)) return res.json([]);
        
        const backups = fs.readdirSync(backupDir)
            .filter(f => f.endsWith('.db'))
            .map(f => {
                const stat = fs.statSync(path.join(backupDir, f));
                return {
                    file: f,
                    size: formatFileSize(stat.size),
                    created: stat.birthtime,
                    downloadUrl: `/api/admin/backup/download/${f}`
                };
            })
            .sort((a, b) => b.created - a.created);
        
        res.json(backups);
    } catch (error) {
        console.error('Error loading backups:', error);
        res.status(500).json({ error: 'Failed to load backups' });
    }
});

app.get('/api/admin/backup/download/:file', isAdmin, (req, res) => {
    try {
        const backupFile = path.join('./backups', req.params.file);
        if (!fs.existsSync(backupFile)) {
            return res.status(404).json({ error: 'Backup not found' });
        }
        res.download(backupFile);
    } catch (error) {
        console.error('Error downloading backup:', error);
        res.status(500).json({ error: 'Failed to download backup' });
    }
});

app.post('/api/admin/restore/:file', isAdmin, (req, res) => {
    try {
        const backupFile = path.join('./backups', req.params.file);
        if (!fs.existsSync(backupFile)) {
            return res.status(404).json({ error: 'Backup not found' });
        }

        const preRestoreBackup = `./backups/pre-restore-${Date.now()}.db`;
        fs.copyFileSync('./data/database.sqlite', preRestoreBackup);

        // Restore backup
        fs.copyFileSync(backupFile, './data/database.sqlite');
        
        res.json({ success: true, message: 'Database restored successfully' });
    } catch (error) {
        console.error('Error restoring backup:', error);
        res.status(500).json({ error: 'Failed to restore backup' });
    }
});

app.post('/api/admin/videos', isAdmin, upload.single('video'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: 'No file uploaded' });
        }

        const { title, description } = req.body;
        
        if (!title) {
            return res.status(400).json({ error: 'Video title is required' });
        }

        await dbRun(
            'INSERT INTO videos (filename, title, description, size, uploaded_by, uploaded_at, views) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [req.file.filename, title, description || '', req.file.size, req.session.userId, new Date().toISOString(), 0]
        );
        
        res.json({ 
            success: true, 
            filename: req.file.filename,
            title: title,
            message: 'Video uploaded successfully'
        });
    } catch (error) {
        console.error('Error uploading video:', error);
        res.status(500).json({ error: 'Failed to upload video' });
    }
});

app.put('/api/admin/videos/:id', isAdmin, async (req, res) => {
    try {
        const { title, description } = req.body;
        const videoId = req.params.id;

        await dbRun(
            'UPDATE videos SET title = ?, description = ? WHERE id = ?',
            [title, description, videoId]
        );

        res.json({ success: true, message: 'Video updated successfully' });
    } catch (error) {
        console.error('Error updating video:', error);
        res.status(500).json({ error: 'Failed to update video' });
    }
});

app.delete('/api/admin/videos/:id', isAdmin, async (req, res) => {
    try {
        const videoId = req.params.id;
        
        const video = await dbGet('SELECT filename FROM videos WHERE id = ?', [videoId]);
        
        if (video) {
            const filepath = path.join('./uploads', video.filename);
            if (fs.existsSync(filepath)) {
                fs.unlinkSync(filepath);
            }
        }

        await dbRun('DELETE FROM videos WHERE id = ?', [videoId]);
        res.json({ success: true, message: 'Video deleted successfully' });
    } catch (error) {
        console.error('Error deleting video:', error);
        res.status(500).json({ error: 'Failed to delete video' });
    }
});

app.get('/api/profile/:id', isAuthenticated, async (req, res) => {
    try {
        if (req.session.userId != req.params.id && !req.session.isAdmin) {
            return res.status(403).json({ error: 'Access denied' });
        }

        const user = await dbGet(`
            SELECT u.*, 
                   (SELECT COUNT(*) FROM video_progress WHERE user_id = u.id AND completed = 1) as videos_watched,
                   (SELECT COUNT(*) FROM login_activities WHERE user_id = u.id) as total_logins
            FROM users u
            WHERE u.id = ?
        `, [req.params.id]);

        const activities = await dbAll(`
            SELECT * FROM login_activities 
            WHERE user_id = ? 
            ORDER BY login_time DESC 
            LIMIT 20
        `, [req.params.id]);

        const videoProgress = await dbAll(`
            SELECT v.*, vp.completed, vp.watched_at
            FROM videos v
            LEFT JOIN video_progress vp ON v.id = vp.video_id AND vp.user_id = ?
            ORDER BY v.uploaded_at DESC
        `, [req.params.id]);

        const totalVideos = videoProgress.length;
        const completedVideos = videoProgress.filter(v => v.completed).length;
        const completionRate = totalVideos > 0 ? Math.round((completedVideos / totalVideos) * 100) : 0;

        res.json({ 
            user, 
            activities,
            videoProgress,
            stats: {
                totalVideos,
                completedVideos,
                completionRate,
                totalLogins: user.total_logins || 0,
                memberSince: user.created_at,
                lastLogin: user.last_login
            }
        });
    } catch (error) {
        console.error('Error loading profile:', error);
        res.status(500).json({ error: 'Failed to load profile' });
    }
});

app.post('/api/change-password', isAuthenticated, async (req, res) => {
    try {
        const { currentPassword, newPassword } = req.body;
        
        if (newPassword.length < 6) {
            return res.status(400).json({ error: 'Password must be at least 6 characters' });
        }

        const user = await dbGet('SELECT * FROM users WHERE id = ?', [req.session.userId]);

        if (!await bcrypt.compare(currentPassword, user.password)) {
            return res.status(401).json({ error: 'Current password is incorrect' });
        }

        const hashedPassword = await bcrypt.hash(newPassword, 10);
        await dbRun('UPDATE users SET password = ?, updated_at = ? WHERE id = ?', 
            [hashedPassword, new Date().toISOString(), req.session.userId]);

        res.json({ success: true, message: 'Password changed successfully' });
    } catch (error) {
        console.error('Error changing password:', error);
        res.status(500).json({ error: 'Failed to change password' });
    }
});

function formatFileSize(bytes) {
    if (bytes === 0) return '0 B';
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(1024));
    return (bytes / Math.pow(1024, i)).toFixed(2) + ' ' + sizes[i];
}

function logActivity(message) {
    const logFile = `./logs/activity-${new Date().toISOString().split('T')[0]}.log`;
    const logMessage = `[${new Date().toISOString()}] ${message}\n`;
    fs.appendFileSync(logFile, logMessage);
}

app.use(express.static('public'));
app.use('/uploads', express.static('uploads'));
app.use('/js', express.static('public/js'));
app.use('/css', express.static('public/css'));

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/dashboard', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'dashboard.html'));
});

app.get('/admin', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

app.get('/profile', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'profile.html'));
});

app.get('/watch', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'watch.html'));
});

app.use((err, req, res, next) => {
    console.error('Server error:', err.stack);
    logActivity(`Error: ${err.message}`);
    res.status(500).json({ error: err.message || 'Something went wrong!' });
});

app.use((req, res) => {
    res.status(404).json({ error: 'Route not found' });
});

app.listen(PORT, () => {
    console.log('\n' + '='.repeat(70));
    console.log('🚀 PROFESSIONAL LMS STARTED SUCCESSFULLY');
    console.log('='.repeat(70));
    console.log(`📡 Server: http://localhost:${PORT}`);
    console.log(`👤 Admin: xnoctive / syedalihassan#123`);
    console.log(`👥 Student: student1 / student123`);
    console.log(`📁 Uploads: ./uploads`);
    console.log(`💾 Backups: ./backups`);
    console.log(`📊 Database: ./data/database.sqlite`);
    console.log('='.repeat(70) + '\n');
});