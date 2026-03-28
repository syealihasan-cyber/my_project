(function() {
    console.log('📢 Loading notification system...');
    
    class NotificationSystem {
        constructor() {
            this.notifications = [];
            this.createContainer();
            this.setupStyles();
            console.log('✅ Notification system ready');
        }

        createContainer() {
            const existing = document.getElementById('notification-container');
            if (existing) existing.remove();

            const container = document.createElement('div');
            container.id = 'notification-container';
            container.style.cssText = `
                position: fixed;
                top: 20px;
                right: 20px;
                z-index: 999999;
                display: flex;
                flex-direction: column;
                gap: 10px;
                max-width: 400px;
                width: calc(100% - 40px);
                pointer-events: none;
            `;
            document.body.appendChild(container);
            this.container = container;
        }

        setupStyles() {
            if (document.getElementById('notification-styles')) return;
            
            const style = document.createElement('style');
            style.id = 'notification-styles';
            style.textContent = `
                @keyframes slideIn {
                    from { transform: translateX(100%); opacity: 0; }
                    to { transform: translateX(0); opacity: 1; }
                }
                @keyframes slideOut {
                    from { transform: translateX(0); opacity: 1; }
                    to { transform: translateX(100%); opacity: 0; }
                }
                @keyframes fadeIn {
                    from { opacity: 0; transform: scale(0.9); }
                    to { opacity: 1; transform: scale(1); }
                }
                .notification-item {
                    pointer-events: auto;
                    animation: slideIn 0.3s ease;
                    border-radius: 8px;
                    padding: 16px 20px;
                    box-shadow: 0 4px 12px rgba(0,0,0,0.15);
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    color: white;
                    font-size: 14px;
                    font-weight: 500;
                    cursor: pointer;
                }
                .notification-item.closing {
                    animation: slideOut 0.3s ease forwards;
                }
                .notification-success { background: #10b981; }
                .notification-error { background: #ef4444; }
                .notification-warning { background: #f59e0b; }
                .notification-info { background: #3b82f6; }
                .modal-overlay {
                    position: fixed;
                    top: 0; left: 0; right: 0; bottom: 0;
                    background: rgba(0,0,0,0.5);
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    z-index: 1000000;
                    animation: fadeIn 0.2s ease;
                }
                .modal-content {
                    background: white;
                    border-radius: 12px;
                    padding: 24px;
                    max-width: 400px;
                    width: 90%;
                    box-shadow: 0 20px 60px rgba(0,0,0,0.3);
                }
            `;
            document.head.appendChild(style);
        }

        show(message, type = 'info', duration = 5000) {
            const types = {
                success: { bg: '#10b981', icon: 'fa-check-circle', class: 'notification-success' },
                error: { bg: '#ef4444', icon: 'fa-exclamation-circle', class: 'notification-error' },
                warning: { bg: '#f59e0b', icon: 'fa-exclamation-triangle', class: 'notification-warning' },
                info: { bg: '#3b82f6', icon: 'fa-info-circle', class: 'notification-info' }
            };

            const config = types[type] || types.info;

            const notification = document.createElement('div');
            notification.className = `notification-item ${config.class}`;
            notification.innerHTML = `
                <div style="display: flex; align-items: center; gap: 12px; flex: 1;">
                    <i class="fas ${config.icon}"></i>
                    <span>${message}</span>
                </div>
                <button class="close-btn" style="background: none; border: none; color: white; cursor: pointer; opacity: 0.8;">
                    <i class="fas fa-times"></i>
                </button>
            `;

            const closeBtn = notification.querySelector('.close-btn');
            closeBtn.onclick = (e) => {
                e.stopPropagation();
                this.close(notification);
            };

            notification.onclick = () => this.close(notification);

            this.container.appendChild(notification);

            if (duration > 0) {
                setTimeout(() => this.close(notification), duration);
            }

            return notification;
        }

        close(notification) {
            if (notification.classList.contains('closing')) return;
            notification.classList.add('closing');
            setTimeout(() => notification.remove(), 300);
        }

        success(message, duration = 5000) {
            return this.show(message, 'success', duration);
        }

        error(message, duration = 5000) {
            return this.show(message, 'error', duration);
        }

        warning(message, duration = 5000) {
            return this.show(message, 'warning', duration);
        }

        info(message, duration = 5000) {
            return this.show(message, 'info', duration);
        }

        confirm(message, title = 'Confirm') {
            return new Promise((resolve) => {
                const overlay = document.createElement('div');
                overlay.className = 'modal-overlay';
                overlay.innerHTML = `
                    <div class="modal-content">
                        <h3 style="margin: 0 0 16px; color: #1f2937;">${title}</h3>
                        <p style="margin: 0 0 24px; color: #4b5563;">${message}</p>
                        <div style="display: flex; gap: 12px; justify-content: flex-end;">
                            <button class="cancel-btn" style="padding: 8px 16px; border: 1px solid #ddd; background: white; border-radius: 6px; cursor: pointer;">Cancel</button>
                            <button class="confirm-btn" style="padding: 8px 16px; border: none; background: #f59e0b; color: white; border-radius: 6px; cursor: pointer;">Confirm</button>
                        </div>
                    </div>
                `;

                document.body.appendChild(overlay);

                const cleanup = () => overlay.remove();

                overlay.querySelector('.confirm-btn').onclick = () => {
                    cleanup();
                    resolve(true);
                };

                overlay.querySelector('.cancel-btn').onclick = () => {
                    cleanup();
                    resolve(false);
                };

                overlay.onclick = (e) => {
                    if (e.target === overlay) {
                        cleanup();
                        resolve(false);
                    }
                };
            });
        }
    }

    // Create global instance
    window.notify = new NotificationSystem();
    console.log('✅ Notify object created:', window.notify);
})();

// Double-check notify is defined
if (typeof notify === 'undefined') {
    console.error('❌ Notify failed to initialize!');
} else {
    console.log('✅ Notify is ready to use');
}