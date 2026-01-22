const API_BASE = '';
const GOOGLE_CLIENT_ID = "1049098638662-gmjol59s0g2o1ht0132e9iopqbpc0c26.apps.googleusercontent.com";
let cart = [], favorites = [], allProducts = [], currentUser = null, currentDetailId = null;
let pendingEmail = ""; // Store email for OTP verification flow
let lastOrderDetails = null;

async function apiFetch(endpoint, method = 'GET', body = null) {
    const options = { method: method, headers: { 'Content-Type': 'application/json', 'ngrok-skip-browser-warning': 'true' } };
    if (body) options.body = JSON.stringify(body);
    const response = await fetch(`${API_BASE}${endpoint}`, options);
    return response.json();
}

async function syncUserData() {
    if (currentUser) {
        // --- LOGGED IN: Save to Server ---
        // We optimistically update the UI first, then send data silently
        currentUser.cart = cart;
        currentUser.favorites = favorites;
        localStorage.setItem('shopUser', JSON.stringify(currentUser)); // Keep local session updated

        try {
            await apiFetch('/api/update-user-data', 'POST', {
                current_email: currentUser.email,
                cart: cart,
                favorites: favorites
            });
            // console.log("Synced with server");
        } catch (e) {
            console.error("Sync failed", e);
        }
    } else {
        // --- GUEST: Save to LocalStorage ---
        localStorage.setItem('shopCart', JSON.stringify(cart));
        localStorage.setItem('shopFavorites', JSON.stringify(favorites));
    }
}

document.addEventListener('DOMContentLoaded', () => {
    // Theme setup...
    if (localStorage.getItem('shopTheme') === 'dark') {
        document.body.classList.add('dark-mode');
        // ... toggle setup
    }

    // LOAD USER & DATA
    const savedUser = localStorage.getItem('shopUser');
    if (savedUser) {
        currentUser = JSON.parse(savedUser);
        updateProfileUI();

        // IF USER IS LOGGED IN, USE THEIR CLOUD DATA
        // We default to [] if the field is missing (for old users)
        cart = currentUser.cart || [];
        favorites = currentUser.favorites || [];
    } else {
        // IF GUEST, LOAD FROM LOCAL STORAGE
        const savedCart = localStorage.getItem('shopCart');
        if (savedCart) cart = JSON.parse(savedCart);

        const savedFavs = localStorage.getItem('shopFavorites');
        if (savedFavs) favorites = JSON.parse(savedFavs);
    }

    // Refresh UIs
    updateCartUI();
    // Start Carousel & Fetch Products... (keep existing code)
    initCarousel();
    setTimeout(() => {
        apiFetch('/api/products').then(data => {
            allProducts = data;
            renderProducts(data);
            document.getElementById('skeleton-loader').classList.add('hidden');
            document.getElementById('product-list').classList.remove('hidden');

            // Re-render favorites if we are on that tab
            if (!document.getElementById('favorites-view').classList.contains('hidden')) {
                renderFavorites();
            }
        });
    }, 800);
});

// ==========================================
// AUTHENTICATION & GOOGLE LOGIN
// ==========================================

function openAuthModal() {
    document.getElementById('auth-modal').classList.remove('hidden');
    showLogin();

    // Initialize Google Button when modal opens
    initGoogleAuth();
}

// 2. NEW FUNCTION TO INITIALIZE GOOGLE BUTTONS
function initGoogleAuth() {
    if (typeof google === 'undefined') return;

    google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: handleGoogleCredentialResponse
    });

    const containerWidth = document.querySelector('.auth-container').offsetWidth - 60;

    // Default configuration
    const btnConfig = {
        theme: "outline", // Default theme
        size: "large",
        shape: "pill",
        logo_alignment: "left",
        width: containerWidth
    };

    // Render Login Button (Keep dynamic or standard)
    const loginContainer = document.getElementById("google-btn-login");
    if (loginContainer) {
        google.accounts.id.renderButton(
            loginContainer,
            {
                ...btnConfig,
                // Optional: Force black here too if you want, or keep it dynamic
                theme: document.body.classList.contains('dark-mode') ? "filled_black" : "outline",
                text: "signin_with"
            }
        );
    }

    // Render Register Button -> FORCE BLACK BACKGROUND
    const regContainer = document.getElementById("google-btn-register");
    if (regContainer) {
        google.accounts.id.renderButton(
            regContainer,
            {
                ...btnConfig,
                theme: "filled_black", // <--- THIS FORCES THE BACKGROUND TO BLACK
                text: "signup_with"
            }
        );
    }
}

// 3. HANDLE THE RESPONSE FROM GOOGLE
async function handleGoogleCredentialResponse(response) {
    // response.credential contains the secure JWT token
    console.log("Google Token:", response.credential);

    showToast("Verifying with Google...", "success");

    try {
        // Send token to backend
        const res = await apiFetch('/api/google-login', 'POST', { token: response.credential });

        if (res.success) {
            currentUser = res.user;
            localStorage.setItem('shopUser', JSON.stringify(currentUser));
            updateProfileUI();
            closeAuthModal();
            showToast("Successfully Logged In", "success");
            switchTab('profile');
        } else {
            alert(res.message);
        }
    } catch (e) {
        console.error(e);
        alert("Google Login Error");
    }
}

/* ==========================================
   FORGOT PASSWORD LOGIC
   ========================================== */

let recoveryEmail = "";

// 1. Show the Forgot Password View
function showForgotPass() {
    // Hide all other views inside auth-container
    document.getElementById('login-form').classList.add('hidden');
    document.getElementById('register-form').classList.add('hidden');
    document.getElementById('verify-form').classList.add('hidden');

    // Show Forgot View
    const forgotForm = document.getElementById('forgot-form');
    forgotForm.classList.remove('hidden');

    // Reset to Step 1
    document.getElementById('forgot-step-1').classList.remove('hidden');
    document.getElementById('forgot-step-2').classList.add('hidden');

    // Clear inputs
    document.getElementById('forgot-email').value = "";
    document.getElementById('forgot-otp').value = "";
    document.getElementById('forgot-new-pass').value = "";
    document.getElementById('forgot-confirm-pass').value = "";
}

// 2. Step 1: Send Email Code
async function initiateForgotPass() {
    const email = document.getElementById('forgot-email').value.trim();
    if (!email) return showToast("Please enter your email", "error");

    const btn = document.querySelector('#forgot-step-1 .btn-primary-block');
    const originalText = btn.innerHTML;
    btn.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> Sending Code...';
    btn.disabled = true;

    try {
        // Calls your existing backend: /api/request-password-otp
        const response = await apiFetch('/api/request-password-otp', 'POST', { email: email });

        if (response.success) {
            recoveryEmail = email;
            document.getElementById('forgot-email-display').innerText = email;

            // Switch to Step 2
            document.getElementById('forgot-step-1').classList.add('hidden');
            document.getElementById('forgot-step-2').classList.remove('hidden');
            showToast("Recovery code sent!", "success");
        } else {
            showToast(response.message || "User not found", "error");
        }
    } catch (e) {
        console.error(e);
        showToast("Connection Error", "error");
    } finally {
        btn.innerHTML = originalText;
        btn.disabled = false;
    }
}

// 3. Step 2: Verify & Reset
async function finishForgotPass() {
    // 1. Safely get elements
    const codeInput = document.getElementById('forgot-otp');
    const newPassInput = document.getElementById('forgot-new-pass');
    const confirmPassInput = document.getElementById('forgot-confirm-pass'); // Might not exist

    // 2. Get values safely
    const code = codeInput ? codeInput.value.trim() : "";
    const newPass = newPassInput ? newPassInput.value : "";
    const confirmPass = confirmPassInput ? confirmPassInput.value : "";

    // 3. Validation
    if (code.length < 6) return showToast("Please enter the 6-digit code", "error");
    if (newPass.length < 6) return showToast("Password must be at least 6 characters", "error");

    // Only check for mismatch IF the confirm field actually exists in your HTML
    if (confirmPassInput && newPass !== confirmPass) {
        return showToast("Passwords do not match", "error");
    }

    // 4. Button State (Loading)
    const btn = document.querySelector('#forgot-step-2 .btn-primary-block');
    const originalText = btn ? btn.innerHTML : "Reset Password";
    if (btn) {
        btn.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> Updating...';
        btn.disabled = true;
    }

    try {
        const response = await apiFetch('/api/change-password', 'POST', {
            email: recoveryEmail, // Ensure this variable is set from step 1
            code: code,
            new_password: newPass
        });

        if (response.success) {
            showToast("Password Reset Successful!", "success");
            showLogin();
            // Optional: Auto-fill email
            const loginEmail = document.getElementById('login-email');
            if (loginEmail) loginEmail.value = recoveryEmail;
        } else {
            showToast(response.message, "error");
        }
    } catch (e) {
        console.error(e);
        showToast("Reset failed. Please try again.", "error");
    } finally {
        if (btn) {
            btn.innerHTML = originalText;
            btn.disabled = false;
        }
    }
}

function closeAuthModal() {
    document.getElementById('auth-modal').classList.add('hidden');
}

function showRegister() {
    document.getElementById('login-form').classList.add('hidden');
    document.getElementById('verify-form').classList.add('hidden');
    document.getElementById('register-form').classList.remove('hidden');
}

function showLogin() {
    // Hide all other forms
    document.getElementById('register-form').classList.add('hidden');
    document.getElementById('verify-form').classList.add('hidden');

    // NEW: Hide the Forgot Password form
    const forgotForm = document.getElementById('forgot-form');
    if (forgotForm) forgotForm.classList.add('hidden');

    // Show Login
    document.getElementById('login-form').classList.remove('hidden');
}

function showVerify(email) {
    pendingEmail = email;
    const display = document.getElementById('verify-email-display');
    if (display) display.innerText = email;
    document.getElementById('login-form').classList.add('hidden');
    document.getElementById('register-form').classList.add('hidden');
    document.getElementById('verify-form').classList.remove('hidden');
}

// 1. STANDARD LOGIN
async function loginUser() {
    const email = document.getElementById('login-email').value;
    const pass = document.getElementById('login-pass').value;
    const btn = document.querySelector('#login-form .btn-primary-block');

    if (!email || !pass) return alert("Please fill all fields");

    const originalText = btn.innerHTML;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Checking...';
    btn.disabled = true;

    try {
        const response = await apiFetch('/api/login', 'POST', { email, password: pass });

        btn.innerHTML = originalText;
        btn.disabled = false;

        if (response.success && response.require_verification) {
            // STEP 1: CREDENTIALS OK -> SHOW VERIFY SCREEN
            showToast("Code sent to your email", "success");
            showVerify(email);
        } else if (response.success) {
            // DIRECT LOGIN (If you disable OTP later)
            currentUser = response.user;
            localStorage.setItem('shopUser', JSON.stringify(currentUser));
            updateProfileUI();
            closeAuthModal();
            showAuthFeedback('success', 'Welcome Back!', `Good to see you, ${currentUser.name}`, () => {
                switchTab('profile');
            });
            showToast("Welcome back!", "success");
            switchTab('profile');
        } else {
            alert(response.message);
        }
    } catch (error) {
        console.error(error);
        btn.innerHTML = originalText;
        btn.disabled = false;
        alert("Login failed");
    }
}

// 2. REGISTER WITH VERIFICATION FLOW
async function registerUser() {
    const name = document.getElementById('reg-name').value;
    const email = document.getElementById('reg-email').value;
    const pass = document.getElementById('reg-pass').value;

    if (!name || !email || !pass) return alert("Please fill all fields");

    const btn = document.querySelector('#register-form .btn-primary-block');
    const originalText = btn.innerText;
    btn.innerText = "Sending Code...";
    btn.disabled = true;

    try {
        // Call backend to send code (prints to terminal in this demo)
        const response = await apiFetch('/api/send-verification', 'POST', { name, email, password: pass });

        if (response.success) {
            showVerify(email);
        } else {
            alert(response.message);
        }
    } catch (e) {
        console.error(e);
        alert("Connection Error");
    } finally {
        btn.innerText = originalText;
        btn.disabled = false;
    }
}

// 3. VERIFY CODE
async function verifyEmailCode() {
    const code = document.getElementById('otp-code').value;
    if (code.length < 6) return alert("Please enter the 6-digit code");

    const btn = document.querySelector('#verify-form .btn-primary-block');
    btn.innerText = "Verifying...";
    btn.disabled = true;

    try {
        const response = await apiFetch('/api/verify-email', 'POST', { email: pendingEmail, code: code });

        if (response.success) {
            currentUser = response.user;
            localStorage.setItem('shopUser', JSON.stringify(currentUser));
            cart = currentUser.cart || [];
            favorites = currentUser.favorites || [];
            updateCartUI();
            updateProfileUI();
            closeAuthModal();
            showAuthFeedback('success', 'You\'re In!', 'Account verified successfully.', () => {
                switchTab('profile');
            });
            showToast("Account Verified!", "success");
            switchTab('profile');
        } else {
            alert(response.message);
        }
    } catch (e) {
        alert("Verification failed");
    } finally {
        btn.innerText = "Verify & Login";
        btn.disabled = false;
    }
}

// 4. GOOGLE LOGIN SIMULATION
function handleGoogleLogin() {
    const width = 500;
    const height = 600;
    const left = (screen.width / 2) - (width / 2);
    const top = (screen.height / 2) - (height / 2);

    // Open a popup window
    const popup = window.open("", "Google Login", `width=${width},height=${height},top=${top},left=${left}`);

    if (!popup) return alert("Please allow popups for Google Login");

    // Write a Simulated Google Login Page into the popup
    popup.document.write(`
        <html>
        <head>
            <title>Sign in - Google Accounts</title>
            <style>
                body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; background: #fff; }
                .container { width: 100%; max-width: 400px; border: 1px solid #dadce0; border-radius: 8px; padding: 40px; text-align: center; }
                .logo { font-size: 24px; font-weight: bold; color: #4285F4; margin-bottom: 10px; }
                h1 { font-size: 24px; font-weight: 400; margin-bottom: 40px; }
                .account-row { display: flex; align-items: center; gap: 15px; padding: 15px; border-bottom: 1px solid #eee; cursor: pointer; text-align: left; }
                .account-row:hover { background: #f5f5f5; }
                .avatar { width: 40px; height: 40px; border-radius: 50%; background: #4285F4; color: white; display: flex; align-items: center; justify-content: center; font-weight: bold; }
                .info div:first-child { font-weight: 600; font-size: 14px; }
                .info div:last-child { color: #5f6368; font-size: 12px; }
            </style>
        </head>
        <body>
            <div class="container">
                <div class="logo"><span style="color:#4285F4">G</span><span style="color:#EA4335">o</span><span style="color:#FBBC05">o</span><span style="color:#4285F4">g</span><span style="color:#34A853">l</span><span style="color:#EA4335">e</span></div>
                <h1>Choose an account</h1>
                
                <div class="account-row" onclick="selectAccount('user.demo@gmail.com', 'Demo User')">
                    <div class="avatar">D</div>
                    <div class="info">
                        <div>Demo User</div>
                        <div>user.demo@gmail.com</div>
                    </div>
                </div>

                <div class="account-row" onclick="selectAccount('shop.pro@gmail.com', 'Shop Pro')">
                    <div class="avatar" style="background:#34A853">S</div>
                    <div class="info">
                        <div>Shop Pro</div>
                        <div>shop.pro@gmail.com</div>
                    </div>
                </div>

                <script>
                    function selectAccount(email, name) {
                        // Send data back to parent window
                        if (window.opener && !window.opener.closed) {
                            window.opener.finalizeGoogleLogin(email, name);
                            window.close();
                        } else {
                            alert("Parent window closed. Please try again.");
                        }
                    }
                </script>
            </div>
        </body>
        </html>
    `);
}

// Called by the popup window
window.finalizeGoogleLogin = async (email, name) => {
    // 1. Show processing state
    showToast("Verifying with Google...", "success");

    // 2. Call Backend
    try {
        const response = await apiFetch('/api/google-login', 'POST', {
            email: email,
            name: name,
            avatar: `https://ui-avatars.com/api/?name=${name}&background=random&color=fff`
        });

        if (response.success) {
            currentUser = response.user;
            localStorage.setItem('shopUser', JSON.stringify(currentUser));
            updateProfileUI();
            closeAuthModal();
            showAuthFeedback('success', 'Google Login', `Welcome, ${currentUser.name}!`, () => {
                switchTab('profile');
            });
            showToast("Verified & Logged In", "success");
            switchTab('profile');
        } else {
            showToast("Google Login Failed", "error");
        }
    } catch (e) {
        console.error(e);
        showToast("Connection failed", "error");
    }
};

// 1. TRIGGER THE LOGOUT POPUP
function logoutApp() {
    // Open the new confirmation popup
    document.getElementById('logout-confirm-popup').classList.remove('hidden');
}

// 2. CLOSE THE POPUP
function closeLogoutPopup() {
    document.getElementById('logout-confirm-popup').classList.add('hidden');
}

// 3. PERFORM THE ACTUAL LOGOUT (Called when clicking "Log Out" button)
function confirmLogoutAction() {
    closeLogoutPopup();

    // Use the Professional Feedback Popup (from the previous step)
    // to show "See you soon!" message before reloading.
    showAuthFeedback('logout', 'See you soon!', 'You have been logged out.', () => {

        // --- CLEAR DATA ---
        localStorage.removeItem('shopUser');
        currentUser = null;
        cart = [];
        favorites = [];

        // --- RELOAD APP ---
        location.reload();
    });
}

// ==========================================
// CHANGE PASSWORD LOGIC
// ==========================================

function openChangePasswordModal() {
    if (!currentUser) return openAuthModal();

    // Reset Modal State
    document.getElementById('cp-step-1').classList.remove('hidden');
    document.getElementById('cp-step-2').classList.add('hidden');
    document.getElementById('cp-email-display').innerText = currentUser.email;
    document.getElementById('cp-otp').value = "";
    document.getElementById('cp-new-pass').value = "";
    document.getElementById('cp-confirm-pass').value = "";

    document.getElementById('change-pass-modal').classList.remove('hidden');
}

async function sendChangePassOTP() {
    const btn = document.querySelector('#cp-step-1 button');
    const originalText = btn.innerText;
    btn.innerText = "Sending...";
    btn.disabled = true;

    try {
        const response = await apiFetch('/api/request-password-otp', 'POST', { email: currentUser.email });

        if (response.success) {
            showToast("Code Sent!", "success");
            document.getElementById('cp-step-1').classList.add('hidden');
            document.getElementById('cp-step-2').classList.remove('hidden');
        } else {
            showToast(response.message, "error");
        }
    } catch (e) {
        showToast("Connection Error", "error");
    } finally {
        btn.innerText = originalText;
        btn.disabled = false;
    }
}

async function confirmChangePassword() {
    const code = document.getElementById('cp-otp').value;
    const newPass = document.getElementById('cp-new-pass').value;
    const confirmPass = document.getElementById('cp-confirm-pass').value;

    if (code.length < 6) return showToast("Invalid Code", "error");
    if (newPass.length < 6) return showToast("Password too short", "error");
    if (newPass !== confirmPass) return showToast("Passwords do not match", "error");

    const btn = document.querySelector('#cp-step-2 button');
    btn.innerText = "Updating...";
    btn.disabled = true;

    try {
        const response = await apiFetch('/api/change-password', 'POST', {
            email: currentUser.email,
            code: code,
            new_password: newPass
        });

        if (response.success) {
            closeModal('change-pass-modal');
            showToast("Password Updated Successfully", "success");
            // Optional: Logout user to force re-login
            // logoutApp(); 
        } else {
            showToast(response.message, "error");
        }
    } catch (e) {
        showToast("Update failed", "error");
    } finally {
        btn.innerText = "Update Password";
        btn.disabled = false;
    }
}

// ==========================================
// UI & CORE FUNCTIONS
// ==========================================

function toggleTheme() {
    document.body.classList.toggle('dark-mode');
    const toggle = document.getElementById('dark-mode-toggle');
    if (toggle) toggle.classList.toggle('active');
    localStorage.setItem('shopTheme', document.body.classList.contains('dark-mode') ? 'dark' : 'light');
}

function switchTab(tabName) {
    if (tabName === 'profile' && !currentUser) { openAuthModal(); return; }
    document.querySelectorAll('.tab-view').forEach(el => el.classList.add('hidden'));
    document.getElementById(`${tabName}-view`).classList.remove('hidden');
    document.querySelectorAll('.nav-item').forEach(i => i.classList.remove('active'));
    if (tabName === 'home') document.querySelectorAll('.nav-item')[0].classList.add('active');
    if (tabName === 'favorites') { document.querySelectorAll('.nav-item')[1].classList.add('active'); renderFavorites(); }
    if (tabName === 'cart') { document.querySelectorAll('.nav-item')[2].classList.add('active'); updateCartUI(); }
    if (tabName === 'profile') document.querySelectorAll('.nav-item')[3].classList.add('active');
}

function showToast(message, type = 'success') {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    let icon = 'fa-check-circle';
    if (type === 'love') icon = 'fa-heart';
    if (type === 'error') icon = 'fa-exclamation-circle';

    toast.innerHTML = `<i class="fas ${icon}"></i> <span>${message}</span>`;
    container.appendChild(toast);
    setTimeout(() => {
        toast.classList.add('fade-out');
        setTimeout(() => { if (toast.parentElement) toast.remove(); }, 300);
    }, 2000);
}

// PRODUCT FUNCTIONS
function renderProducts(items) {
    document.getElementById('product-list').innerHTML = items.map(p => {
        const statusLabel = p.status || 'In Stock';
        const statusClass = statusLabel.toLowerCase().replace(/\s+/g, '-');
        const isOutOfStock = statusLabel === 'Out of Stock';

        return `
        <div class="product-card" onclick="openProduct(${p.id})">
            <span class="status-badge ${statusClass}">${statusLabel}</span>
            <button class="card-fav-btn" onclick="event.stopPropagation(); toggleFavorite(${p.id})"><i class="${favorites.includes(p.id) ? 'fas fa-heart text-danger' : 'far fa-heart'}"></i></button>
            <img src="${p.image}" class="card-image" loading="lazy">
            <div class="card-title">${p.name}</div>
            <div class="card-cat">${p.category}</div>
            <div class="card-footer">
                <span class="card-price">$${p.price.toFixed(0)}</span>
                ${isOutOfStock ?
                `<button class="btn-add disabled" style="background:#ccc; cursor:not-allowed;" onclick="event.stopPropagation();"><i class="fas fa-ban"></i></button>` :
                `<button class="btn-add" onclick="event.stopPropagation(); addToCart(${p.id})"><i class="fas fa-plus"></i></button>`
            }
            </div>
        </div>`;
    }).join('');
}

function toggleFavorite(id) {
    const index = favorites.indexOf(id);
    if (index > -1) {
        favorites.splice(index, 1);
    } else {
        favorites.push(id);
        showToast('Saved to Favorites', 'love');
    }

    // Update Icons
    const btnIcons = document.querySelectorAll(`button[onclick*="toggleFavorite(${id})"] i`);
    btnIcons.forEach(icon => {
        icon.className = favorites.includes(id) ? 'fas fa-heart text-danger' : 'far fa-heart';
    });

    if (!document.getElementById('favorites-view').classList.contains('hidden')) renderFavorites();

    // SYNC DATA
    syncUserData();
}

function renderFavorites() {
    const favItems = allProducts.filter(p => favorites.includes(p.id));
    const container = document.getElementById('favorites-list');
    if (favItems.length === 0) {
        container.innerHTML = `<div class="empty-state-container"><i class="far fa-heart empty-state-icon"></i><h3 class="fw-bold-dark mb-10">No saved items</h3><button onclick="switchTab('home')" class="empty-state-btn">Start Shopping</button></div>`;
        return;
    }
    container.innerHTML = favItems.map(p => `
        <div class="product-card" onclick="openProduct(${p.id})">
            <div class="card-image-wrapper"><button class="card-fav-btn" onclick="event.stopPropagation(); toggleFavorite(${p.id})"><i class="fas fa-heart text-danger"></i></button><img src="${p.image}" class="card-image"></div>
            <div class="card-content"><div class="card-cat">${p.category}</div><div class="card-title">${p.name}</div>
            <div class="card-footer"><span class="card-price">$${p.price.toFixed(0)}</span><button class="btn-add" onclick="event.stopPropagation(); addToCart(${p.id})"><i class="fas fa-plus"></i></button></div></div>
        </div>`).join('');
}

function openProduct(id) {
    const p = allProducts.find(x => x.id === id);
    currentDetailId = id;
    document.getElementById('detail-img').src = p.image;
    document.getElementById('detail-name').innerText = p.name;
    document.getElementById('detail-price').innerText = '$' + p.price;
    const statusLabel = p.status || 'In Stock';
    const catTag = document.getElementById('detail-category');
    if (catTag) catTag.innerHTML = `${p.category} <span style="margin: 0 5px; color:#ccc;">|</span> <span style="color:var(--primary); font-weight:700;">${statusLabel}</span>`;
    const btn = document.querySelector('#product-modal .btn-primary-block');
    if (statusLabel === 'Out of Stock') { btn.innerText = "Out of Stock"; btn.disabled = true; btn.style.opacity = "0.5"; } else { btn.innerText = "Add to Cart"; btn.disabled = false; btn.style.opacity = "1"; }
    document.getElementById('product-modal').classList.remove('hidden');
}

function closeProductModal() { document.getElementById('product-modal').classList.add('hidden'); }
function addToCartFromDetail() { addToCart(currentDetailId); closeProductModal(); }
function addToCart(id) {
    const p = allProducts.find(x => x.id === id);
    if (p.status === 'Out of Stock') return;

    const item = cart.find(i => i.id === id);
    if (item) {
        item.quantity++;
    } else {
        // ADD "selected: true" HERE
        cart.push({ ...p, quantity: 1, selected: true });
    }

    updateCartUI();
    showToast(`Added ${p.name} to Cart`, 'success');
    syncUserData(); // Save to cloud

    const badge = document.getElementById('cart-count');
    badge.classList.add('bump');
    setTimeout(() => badge.classList.remove('bump'), 300);
}

function updateCartUI() {
    // 1. Calculate Count
    const count = cart.reduce((a, b) => a + b.quantity, 0);
    document.getElementById('cart-count').innerText = count;
    document.getElementById('cart-count').classList.toggle('hidden', count === 0);

    const list = document.getElementById('cart-items');

    // 2. Empty State
    if (cart.length === 0) {
        list.innerHTML = `
            <div class="empty-state-container">
                <i class="fas fa-shopping-bag empty-state-icon"></i>
                <h3 class="fw-bold text-dark mb-10">Your bag is empty</h3>
                <p class="text-gray mb-20" style="font-size:0.9rem;">Looks like you haven't made your choice yet.</p>
                <button onclick="switchTab('home')" class="empty-state-btn">Start Shopping</button>
            </div>`;
        document.getElementById('cart-total').innerText = '$0.00';
        document.getElementById('checkout-btn-total').innerText = '$0.00';
        return;
    }

    // --- CHECK SELECTION STATE ---
    const anySelected = cart.some(i => i.selected);

    // 3. Toolbar (Select All & Bulk Delete)
    let html = `
        <div class="cart-toolbar">
            <label>
                <input type="checkbox" class="modern-checkbox" onchange="toggleSelectAll(this)" ${cart.every(i => i.selected) ? 'checked' : ''}> 
                <span>Select All (${count} items)</span>
            </label>
            
            <button class="bulk-delete-btn ${anySelected ? 'visible' : ''}" onclick="deleteSelectedItems()">
                Delete Selected
            </button>
        </div>
    `;

    // 4. Render Modern Cards
    html += cart.map(i => `
        <div class="cart-modern-card">
            <input type="checkbox" class="modern-checkbox" 
                   onchange="toggleItemSelect(${i.id})" 
                   ${i.selected ? 'checked' : ''}>

            <img src="${i.image}" class="modern-cart-img" onclick="openProduct(${i.id})">

            <div class="modern-cart-content">
                
                <div class="card-top-row">
                    <div class="modern-cart-title" onclick="openProduct(${i.id})">${i.name}</div>
                    <button class="btn-icon-delete" onclick="removeItem(${i.id})">
                        <i class="far fa-trash-alt"></i>
                    </button>
                </div>

                <div class="card-bot-row">
                    <div class="modern-cart-price">$${(i.price * i.quantity).toFixed(0)}</div>
                    
                    <div class="qty-capsule">
                        <button class="qty-capsule-btn" onclick="changeQty(${i.id}, -1)" ${i.quantity <= 1 ? 'disabled' : ''}>
                            <i class="fas fa-minus" style="font-size:0.7rem;"></i>
                        </button>
                        
                        <span class="qty-capsule-text">${i.quantity}</span>
                        
                        <button class="qty-capsule-btn" onclick="changeQty(${i.id}, 1)">
                            <i class="fas fa-plus" style="font-size:0.7rem;"></i>
                        </button>
                    </div>
                </div>

            </div>
        </div>
    `).join('');

    list.innerHTML = html;

    // 5. Totals Logic
    const selectedTotal = cart.reduce((acc, item) => {
        return item.selected ? acc + (item.price * item.quantity) : acc;
    }, 0);

    const btnText = document.querySelector('.checkout-btn-dark');
    document.getElementById('cart-total').innerText = '$' + selectedTotal.toFixed(2);

    // Update Checkout Button
    if (btnText) {
        if (selectedTotal > 0) {
            btnText.innerHTML = `<span>Checkout</span> <span style="background:rgba(255,255,255,0.2); padding:2px 8px; border-radius:6px; font-size:0.9rem;">$${selectedTotal.toFixed(2)}</span>`;
            btnText.style.opacity = "1";
        } else {
            btnText.innerHTML = `<span>Checkout</span>`;
            btnText.style.opacity = "0.7";
        }
    }
}

// Toggle single item selection
function toggleItemSelect(id) {
    const item = cart.find(i => i.id === id);
    if (item) {
        item.selected = !item.selected;
        updateCartUI();
        syncUserData(); // Save state
    }
}

// Toggle "Select All"
function toggleSelectAll(checkbox) {
    const isChecked = checkbox.checked;
    cart.forEach(item => item.selected = isChecked);
    updateCartUI();
    syncUserData();
}

// Delete a single item completely
function removeItem(id) {
    if (confirm("Remove this item?")) {
        cart = cart.filter(i => i.id !== id);
        updateCartUI();
        syncUserData();
        showToast("Item removed", "success");
    }
}

// Delete all items that are currently selected
function deleteSelectedItems() {
    const selectedCount = cart.filter(i => i.selected).length;
    if (selectedCount === 0) return showToast("No items selected", "error");

    if (confirm(`Delete ${selectedCount} selected items?`)) {
        cart = cart.filter(i => !i.selected); // Keep only unselected
        updateCartUI();
        syncUserData();
        showToast("Items deleted", "success");
    }
}

function changeQty(id, chg) {
    const item = cart.find(i => i.id === id);
    if (!item) return;

    item.quantity += chg;
    if (item.quantity <= 0) cart = cart.filter(i => i.id !== id);

    updateCartUI();

    // SYNC DATA
    syncUserData();
}

// CHECKOUT
function checkout() {
    // 1. Filter only selected items
    const itemsToBuy = cart.filter(i => i.selected);

    if (itemsToBuy.length === 0) return showToast("Please select items to checkout", "error");
    if (!currentUser) return openAuthModal();
    if (!currentUser.addresses || currentUser.addresses.length === 0) {
        switchTab('profile');
        document.getElementById('address-modal').classList.remove('hidden');
        return;
    }

    // Update Preview Modal Data
    document.getElementById('checkout-address-display').innerText = currentUser.addresses[0];
    document.getElementById('checkout-phone-display').innerText = currentUser.phone || 'No phone provided';

    document.getElementById('checkout-items-list').innerHTML = itemsToBuy.map(i => `
        <div class="checkout-item-row">
            <div class="item-left">
                <img src="${i.image}" class="item-thumb-xs">
                <div>
                    <div class="fw-bold text-dark" style="font-size:0.9rem;">${i.name}</div>
                    <div class="text-gray" style="font-size:0.8rem;">Qty: ${i.quantity}</div>
                </div>
            </div>
            <div class="fw-bold text-dark">$${(i.price * i.quantity).toFixed(0)}</div>
        </div>`).join('');

    const totalVal = itemsToBuy.reduce((a, b) => a + (b.price * b.quantity), 0);
    const totalStr = '$' + totalVal.toFixed(2);

    document.getElementById('checkout-subtotal').innerText = totalStr;
    document.getElementById('checkout-final-total').innerText = totalStr;
    document.getElementById('checkout-btn-total').innerText = totalStr;

    document.getElementById('checkout-preview-modal').classList.remove('hidden');
}
// 1. OPEN THE POPUP
function confirmOrder() {
    const itemsToBuy = cart.filter(i => i.selected);

    // Validation
    if (itemsToBuy.length === 0) return showToast("No items selected", "error");

    // Calculate Total
    const totalVal = itemsToBuy.reduce((a, b) => a + (b.price * b.quantity), 0);
    const totalStr = '$' + totalVal.toFixed(2);

    // Update Text inside Popup
    document.getElementById('confirm-popup-total').innerText = totalStr;

    // Show Popup
    document.getElementById('confirm-popup').classList.remove('hidden');
}

// 2. CLOSE THE POPUP
function closeConfirmPopup() {
    document.getElementById('confirm-popup').classList.add('hidden');
}

// 3. EXECUTE THE ORDER (API CALL)
function finalizeOrder() {
    const itemsToBuy = cart.filter(i => i.selected);

    // Change Button State inside the Popup
    const btn = document.querySelector('.confirm-btn-yes');
    const originalText = btn.innerText;
    btn.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> Processing...';
    btn.disabled = true;

    // Call Backend
    apiFetch('/api/checkout', 'POST', { cart: itemsToBuy, email: currentUser.email }).then(data => {
        btn.innerText = originalText;
        btn.disabled = false;

        if (data.success) {
            closeConfirmPopup();
            closeModal('checkout-preview-modal');

            // --- 1. PREPARE DATA ---
            // Clean cart logic...
            cart = cart.filter(i => !i.selected);
            currentUser = data.user;
            currentUser.cart = cart;
            syncUserData();
            updateCartUI();
            updateProfileUI();

            // --- 2. POPULATE RECEIPT CARD ---
            // Order ID
            document.getElementById('suc-order-id').innerText = '#' + data.orderId;

            // Total Price
            const totalPaid = itemsToBuy.reduce((a, b) => a + (b.price * b.quantity), 0);
            document.getElementById('suc-total-price').innerText = '$' + totalPaid.toFixed(2);

            // Date
            const now = new Date();
            const dateStr = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
            document.getElementById('suc-date').innerText = dateStr;

            // Customer
            document.getElementById('suc-customer').innerText = currentUser.name;

            // Items List
            const itemsHtml = itemsToBuy.map(item => `
            <div class="mini-item-row">
                <span style="flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; padding-right:10px;">
                    ${item.quantity}x ${item.name}
                </span>
                <span style="font-weight:700;">$${(item.price * item.quantity).toFixed(2)}</span>
            </div>
        `).join('');
            document.getElementById('suc-items-list').innerHTML = itemsHtml;

            // --- 3. SHOW THE MODAL ---
            document.getElementById('success-view').classList.remove('hidden');

        } else {
            closeConfirmPopup();
            showError(data.message);
        }
    }).catch(err => {
        btn.innerText = originalText;
        btn.disabled = false;
        closeConfirmPopup();
        showError("Connection Error");
    });
}

function showInvoice() {
    if (!lastOrderDetails) return showToast("No invoice data found", "error");

    const order = lastOrderDetails;
    const user = order.user;

    // 1. Fill Header Info
    document.getElementById('inv-date').innerText = order.date;
    document.getElementById('inv-id').innerText = '#' + order.id;

    // 2. Fill User Info
    document.getElementById('inv-name').innerText = user.name;
    document.getElementById('inv-email').innerText = user.email;
    document.getElementById('inv-address').innerText = (user.addresses && user.addresses[0]) ? user.addresses[0] : 'No Address';

    // 3. Fill Items
    const itemsHtml = order.items.map(item => `
        <div class="inv-item-row">
            <div class="inv-item-name">
                ${item.name} 
                <span class="inv-item-qty">x${item.quantity}</span>
            </div>
            <div class="inv-item-price">$${(item.price * item.quantity).toFixed(2)}</div>
        </div>
    `).join('');
    document.getElementById('inv-items-container').innerHTML = itemsHtml;

    // 4. Fill Totals
    const totalStr = '$' + order.total.toFixed(2);
    document.getElementById('inv-subtotal').innerText = totalStr;
    document.getElementById('inv-total').innerText = totalStr;

    // 5. Open Modal
    document.getElementById('invoice-modal').classList.remove('hidden');
}

function showAuthFeedback(type, title, msg, callback) {
    const popup = document.getElementById('auth-feedback-popup');
    const iconContainer = document.getElementById('auth-icon-container');
    const titleEl = document.getElementById('auth-popup-title');
    const msgEl = document.getElementById('auth-popup-msg');

    // 1. Setup Content
    titleEl.innerText = title;
    msgEl.innerText = msg;

    // 2. Setup Icon
    iconContainer.className = 'auth-anim-icon ' + (type === 'logout' ? 'logout' : 'success');
    if (type === 'logout') {
        iconContainer.innerHTML = '<i class="fas fa-sign-out-alt"></i>';
    } else {
        iconContainer.innerHTML = '<i class="fas fa-check"></i>';
    }

    // 3. Show Popup with Animation
    popup.classList.remove('hidden');
    requestAnimationFrame(() => {
        popup.classList.add('active-flex');
    });

    // 4. Auto Hide after 2 seconds
    setTimeout(() => {
        popup.classList.remove('active-flex');
        setTimeout(() => {
            popup.classList.add('hidden');
            if (callback) callback();
        }, 200); // Wait for fade out
    }, 2000);
}

function showError(msg) { document.getElementById('error-msg').innerText = msg; document.getElementById('error-view').classList.remove('hidden'); }
function closeErrorScreen() { document.getElementById('error-view').classList.add('hidden'); }
function closeSuccessScreen() { document.getElementById('success-view').classList.add('hidden'); switchTab('home'); }

// PROFILE & SETTINGS
async function openOrders() {
    if (!currentUser) return openAuthModal();
    try {
        const res = await apiFetch('/api/user/refresh', 'POST', { email: currentUser.email });
        if (res.success) {
            currentUser = res.user;
            localStorage.setItem('shopUser', JSON.stringify(currentUser));
        }
    } catch (e) { }

    const list = document.getElementById('orders-list-container');
    const orders = currentUser.orders || [];

    if (orders.length === 0) {
        list.innerHTML = `
            <div class="empty-state-container">
                <i class="fas fa-box-open empty-state-icon"></i>
                <h3 class="fw-bold text-dark mb-10">No orders yet</h3>
                <p class="text-gray">Your history is empty.</p>
            </div>`;
    } else {
        list.innerHTML = orders.map(order => {
            // Logic for thumbnails (max 4)
            const maxThumbs = 4;
            const extra = order.items.length - maxThumbs;
            const thumbsHtml = order.items.slice(0, maxThumbs).map(i =>
                `<img src="${i.image}" class="order-thumb-img">`
            ).join('');
            const moreHtml = extra > 0 ? `<div class="order-thumb-more">+${extra}</div>` : '';

            return `
            <div class="order-card-pro">
                <div class="order-header">
                    <span class="order-id-badge">#${order.id}</span>
                    <span class="status-pill ${order.status.toLowerCase()}">${order.status}</span>
                </div>
                
                <div class="order-thumbs-row">
                    ${thumbsHtml}
                    ${moreHtml}
                </div>

                <div class="order-footer">
                    <div>
                        <span class="order-date-label">Ordered On</span>
                        <div class="order-date-val">${order.date}</div>
                    </div>
                    <div class="order-total-price">$${order.total.toFixed(2)}</div>
                </div>
            </div>`;
        }).join('');
    }
    document.getElementById('orders-modal').classList.remove('hidden');
}

function updateProfileUI() {
    // NAME WITH VERIFIED BADGE
    let nameHTML = currentUser.name;
    if (currentUser.is_verified) {
        nameHTML += ` <i class="fas fa-check-circle verified-badge" title="Verified Account"></i>`;
    }
    document.getElementById('user-name').innerHTML = nameHTML;
    document.getElementById('user-email').innerText = currentUser.email;
    document.getElementById('user-avatar').src = currentUser.avatar || `https://ui-avatars.com/api/?name=${currentUser.name}`;
    document.getElementById('profile-saved-count').innerText = favorites.length;
}

function openEditProfile() {
    if (!currentUser) return openAuthModal();
    document.getElementById('edit-name').value = currentUser.name;
    document.getElementById('edit-email').value = currentUser.email;
    document.getElementById('edit-avatar-preview').src = currentUser.avatar || `https://ui-avatars.com/api/?name=${currentUser.name}`;
    document.getElementById('edit-profile-modal').classList.remove('hidden');
}

function previewImage(event) {
    const file = event.target.files[0];
    if (file) { const reader = new FileReader(); reader.onload = function (e) { document.getElementById('edit-avatar-preview').src = e.target.result; }; reader.readAsDataURL(file); }
}

async function saveProfileChanges() {
    const nameInput = document.getElementById('edit-name').value;
    const emailInput = document.getElementById('edit-email').value;
    const fileInput = document.getElementById('file-upload');
    if (!nameInput || !emailInput) return alert("Required fields missing");

    try {
        const textResponse = await apiFetch('/api/update-user-data', 'POST', { current_email: currentUser.email, new_email: emailInput, name: nameInput });
        if (!textResponse.success) throw new Error(textResponse.message);
        currentUser = textResponse.user;

        if (fileInput.files.length > 0) {
            const formData = new FormData();
            formData.append('avatar', fileInput.files[0]);
            formData.append('email', currentUser.email);
            const uploadRes = await fetch(`${API_BASE}/api/upload-avatar`, { method: 'POST', body: formData });
            const uploadData = await uploadRes.json();
            if (uploadData.success) currentUser = uploadData.user;
        }
        localStorage.setItem('shopUser', JSON.stringify(currentUser));
        updateProfileUI(); closeModal('edit-profile-modal'); showToast('Profile Updated', 'success');
    } catch (e) { alert(e.message || "Update failed"); }
}

function openAddress() {
    document.getElementById('new-address-input').value = (currentUser.addresses && currentUser.addresses[0]) || "";
    document.getElementById('new-phone-input').value = currentUser.phone || "";
    document.getElementById('address-modal').classList.remove('hidden');
}
async function saveAddress() {
    const addr = document.getElementById('new-address-input').value;
    const phone = document.getElementById('new-phone-input').value;
    const btn = document.querySelector('#address-modal button');
    if (!addr) return alert("Address required");
    btn.innerText = "Saving..."; btn.disabled = true;
    const data = await apiFetch('/api/update-user-data', 'POST', { current_email: currentUser.email, addresses: [addr], phone: phone });
    btn.innerText = "Save & Update"; btn.disabled = false;
    if (data.success) { currentUser = data.user; localStorage.setItem('shopUser', JSON.stringify(currentUser)); updateProfileUI(); closeModal('address-modal'); showToast("Address Saved", "success"); }
}

function closeModal(id) { document.getElementById(id).classList.add('hidden'); }
function filterCategory(cat, btn) { document.querySelectorAll('.cat-pill').forEach(el => el.classList.remove('active')); btn.classList.add('active'); if (cat === 'All') { renderProducts(allProducts); } else { const f = allProducts.filter(p => p.category === cat); renderProducts(f); if (f.length === 0) document.getElementById('product-list').innerHTML = `<div class="empty-state-container">No products in ${cat}</div>`; } }
function filterProducts() { const q = document.getElementById('search-input').value.toLowerCase(); renderProducts(allProducts.filter(p => p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q))); }

let carouselInterval;
function initCarousel() {
    const track = document.getElementById('hero-carousel');
    const dots = document.querySelectorAll('.dot');
    track.addEventListener('scroll', () => { const i = Math.round(track.scrollLeft / track.offsetWidth); dots.forEach(d => d.classList.remove('active')); if (dots[i]) dots[i].classList.add('active'); });
    startAutoPlay(); track.addEventListener('touchstart', stopAutoPlay); track.addEventListener('touchend', startAutoPlay);
}
function startAutoPlay() { stopAutoPlay(); carouselInterval = setInterval(() => { const t = document.getElementById('hero-carousel'); if (t.scrollLeft >= t.scrollWidth - t.clientWidth - 10) t.scrollTo({ left: 0, behavior: 'smooth' }); else t.scrollBy({ left: t.offsetWidth, behavior: 'smooth' }); }, 4000); }
function stopAutoPlay() { clearInterval(carouselInterval); }
function scrollToSlide(i) { const t = document.getElementById('hero-carousel'); t.scrollTo({ left: t.offsetWidth * i, behavior: 'smooth' }); stopAutoPlay(); startAutoPlay(); }