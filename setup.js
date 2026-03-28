const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcryptjs');
const fs = require('fs');
const path = require('path');

if (!fs.existsSync('./data')) {
    fs.mkdirSync('./data', { recursive: true });
}

const db = new sqlite3.Database('./data/database.sqlite');

async function setupDatabase() {
    console.log('='.repeat(60));
    console.log('🔧 DATABASE SETUP UTILITY');
    console.log('='.repeat(60));

    db.serialize(() => {
        // Users table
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
            updated_at TEXT
        )`);

        // Video progress table
        db.run(`CREATE TABLE IF NOT EXISTS video_progress (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            video_filename TEXT NOT NULL,
            completed INTEGER DEFAULT 0,
            watched_at TEXT,
            FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
            UNIQUE(user_id, video_filename)
        )`);

        // Login activities table
        db.run(`CREATE TABLE IF NOT EXISTS login_activities (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            login_time TEXT,
            ip_address TEXT,
            user_agent TEXT,
            FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        )`);

        console.log('✅ Tables created successfully');
    });

    setTimeout(async () => {
        try {
            db.get('SELECT * FROM users WHERE name = ?', ['xnoctive'], async (err, admin) => {
                if (err) {
                    console.error('Error checking admin:', err);
                    return;
                }

                if (!admin) {
                    const hashedPassword = await bcrypt.hash('syedalihassan#123', 10);
                    db.run(
                        'INSERT INTO users (name, email, password, role, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?)',
                        ['xnoctive', 'admin@lms.local', hashedPassword, 'admin', 1, new Date().toISOString()],
                        function(err) {
                            if (err) {
                                console.error('Error creating admin:', err);
                            } else {
                                console.log('✅ Admin user created: xnoctive / syedalihassan#123');
                            }
                        }
                    );
                } else {
                    console.log('✅ Admin user already exists');
                }

                db.get('SELECT * FROM users WHERE name = ?', ['student1'], async (err, student) => {
                    if (err) {
                        console.error('Error checking student:', err);
                        return;
                    }

                    if (!student) {
                        const hashedPassword = await bcrypt.hash('student123', 10);
                        db.run(
                            'INSERT INTO users (name, email, password, role, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?)',
                            ['student1', 'student1@lms.local', hashedPassword, 'student', 1, new Date().toISOString()],
                            function(err) {
                                if (err) {
                                    console.error('Error creating student:', err);
                                } else {
                                    console.log('✅ Student user created: student1 / student123');
                                }
                            }
                        );
                    } else {
                        console.log('✅ Student user already exists');
                    }

                    setTimeout(() => {
                        db.all('SELECT id, name, email, role, is_active, is_blocked, created_at FROM users', [], (err, users) => {
                            if (err) {
                                console.error('Error fetching users:', err);
                            } else {
                                console.log('\n📊 Users in database:');
                                console.log('-'.repeat(60));
                                users.forEach(user => {
                                    console.log(`ID: ${user.id} | Name: ${user.name} | Role: ${user.role} | Active: ${user.is_active ? 'Yes' : 'No'}`);
                                });
                                console.log('-'.repeat(60));
                                console.log('\n✅ Setup complete! You can now login with:');
                                console.log('   Admin:  xnoctive / syedalihassan#123');
                                console.log('   Student: student1 / student123');
                                console.log('='.repeat(60));
                            }
                            db.close();
                        });
                    }, 500);
                });
            });
        } catch (error) {
            console.error('Setup error:', error);
        }
    }, 1000);
}

setupDatabase();