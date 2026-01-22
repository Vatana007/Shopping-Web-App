import os
import json
import time
import datetime
import requests
import random
import smtplib
from email.mime.text import MIMEText
from flask import Flask, render_template, jsonify, request
from flask_cors import CORS
from werkzeug.utils import secure_filename

app = Flask(__name__, template_folder='.', static_folder='static')
CORS(app)

# ======================================================
#  ⚠️  CONFIGURATION (YOU MUST FILL THESE IN)
# ======================================================
# 1. EMAIL SETTINGS (Generate App Password at: myaccount.google.com/security)
SENDER_EMAIL = "vuthvatana.study@gmail.com" 
SENDER_PASSWORD = "unkt yiyj yoel rkkv" 

# 2. TELEGRAM SETTINGS (For Order Notifications)
TELEGRAM_BOT_TOKEN = '8381531910:AAFW6dvkHHah51Y8qnMsMyUBfnc2AyEPn9g' 
TELEGRAM_CHAT_ID = '-1003544102915'

# ======================================================
#  FILE PATHS & STORAGE
# ======================================================
basedir = os.path.abspath(os.path.dirname(__file__))
USERS_FILE = os.path.join(basedir, 'users.json')
PRODUCTS_FILE = os.path.join(basedir, 'products.json') 
UPLOAD_FOLDER = os.path.join(basedir, 'static/uploads')
app.config['UPLOAD_FOLDER'] = UPLOAD_FOLDER

if not os.path.exists(UPLOAD_FOLDER):
    os.makedirs(UPLOAD_FOLDER)

# In-memory storage for verification codes
# Structure: { "email": { "code": "123456", "type": "LOGIN/REGISTER", "data": {...} } }
pending_verifications = {}

# ======================================================
#  HELPER FUNCTIONS
# ======================================================

def load_json(file_path, default_data=[]):
    """Load JSON data safely, return default if missing."""
    if not os.path.exists(file_path):
        return default_data
    try:
        with open(file_path, 'r') as f:
            return json.load(f)
    except:
        return default_data

def save_json(file_path, data):
    """Save data to JSON file."""
    with open(file_path, 'w') as f:
        json.dump(data, f, indent=4)

def send_email_code(to_email, code):
    """Send a real email using Gmail SMTP."""
    try:
        subject = "ShopPro Verification Code"
        body = f"Hello,\n\nYour verification code is: {code}\n\nDo not share this code with anyone."
        
        msg = MIMEText(body)
        msg['Subject'] = subject
        msg['From'] = SENDER_EMAIL
        msg['To'] = to_email

        with smtplib.SMTP_SSL('smtp.gmail.com', 465) as server:
            server.login(SENDER_EMAIL, SENDER_PASSWORD)
            server.sendmail(SENDER_EMAIL, to_email, msg.as_string())
        
        print(f"✅ Email sent to {to_email}")
        return True
    except Exception as e:
        print(f"❌ Failed to send email: {e}")
        return False

def send_telegram_notification(order, email, address):
    """Send new order alert to Telegram."""
    try:
        items_str = ""
        for item in order['items']:
            items_str += f"- {item['quantity']}x {item['name']} (${item['price']})\n"

        message = (
            f"\U0001F4E6 <b>New Order Received!</b>\n\n"
            f"\U0001F464 <b>Customer:</b> {email}\n"
            f"\U0001F4CD <b>Address:</b> {address}\n" 
            f"\U0001F4B0 <b>Total:</b> ${order['total']:.2f}\n"
            f"\U0001F194 <b>Order ID:</b> {order['id']}\n\n"
            f"<b>Items:</b>\n{items_str}"
        )
        url = f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/sendMessage"
        payload = {"chat_id": TELEGRAM_CHAT_ID, "text": message, "parse_mode": "HTML"}
        requests.post(url, json=payload)
    except Exception as e:
        print(f"Failed to send Telegram notification: {e}")

# Default Products Fallback
DEFAULT_PRODUCTS = [
    {"id": 1, "name": "Nike Air Zoom", "price": 120.0, "image": "https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=500&q=80", "category": "Shoes", "status": "In Stock"},
    {"id": 2, "name": "Apple Watch S8", "price": 399.0, "image": "https://images.unsplash.com/photo-1546868871-7041f2a55e12?w=500&q=80", "category": "Tech", "status": "New Arrival"}
]

# ======================================================
#  CORE ROUTES
# ======================================================

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/admin')
def admin_panel():
    return render_template('admin.html')

@app.route('/api/products', methods=['GET'])
def get_products():
    products = load_json(PRODUCTS_FILE, DEFAULT_PRODUCTS)
    # Patch older data to have 'status'
    for p in products:
        if 'status' not in p: p['status'] = 'In Stock'
    return jsonify(products)

# ======================================================
#  AUTHENTICATION ROUTES (LOGIN / REGISTER / GOOGLE)
# ======================================================

@app.route('/api/login', methods=['POST'])
def login():
    """
    Step 1 of Login: Check credentials -> Generate Code -> Send Email
    """
    data = request.json
    email = data['email']
    password = data['password']
    
    users = load_json(USERS_FILE)
    user = next((u for u in users if u['email'] == email and u['password'] == password), None)
    
    if not user:
        return jsonify({"success": False, "message": "Invalid email or password"}), 401
        
    # Generate OTP
    code = str(random.randint(100000, 999999))
    
    # Store OTP with 'LOGIN' type
    pending_verifications[email] = {
        "code": code,
        "type": "LOGIN",
        "user_data": user
    }
    
    # Send Code
    success = send_email_code(email, code)
    
    if success:
        return jsonify({"success": True, "require_verification": True, "message": "Verification code sent to email"})
    else:
        # Fallback for testing if email fails
        print(f"⚠️ EMAIL FAILED. DEBUG CODE: {code}")
        return jsonify({"success": True, "require_verification": True, "message": "Email failed (Check console for code)"})

@app.route('/api/send-verification', methods=['POST'])
def send_verification_register():
    """
    Step 1 of Registration: Check if user exists -> Generate Code -> Send Email
    """
    data = request.json
    email = data['email']
    
    users = load_json(USERS_FILE)
    if any(u['email'] == email for u in users):
        return jsonify({"success": False, "message": "Email already registered"}), 400

    code = str(random.randint(100000, 999999))
    
    pending_verifications[email] = {
        "code": code,
        "type": "REGISTER",
        "user_data": {
            "name": data['name'], 
            "email": email, 
            "password": data['password'],
            "avatar": None, 
            "balance": 0.00, 
            "addresses": [], 
            "orders": [],
            "cart": [],       # <--- Added default
            "favorites": [],  # <--- Added default
            "auth_method": "email",
            "is_verified": True
        }
    }
    
    success = send_email_code(email, code)
    
    if success:
        return jsonify({"success": True, "message": "Code sent"})
    else:
        print(f"⚠️ EMAIL FAILED. DEBUG CODE: {code}")
        return jsonify({"success": True, "message": "Code sent (check console)"})

@app.route('/api/verify-email', methods=['POST'])
def verify_email():
    """
    Step 2: Validate OTP. Handles both Login and Register scenarios.
    """
    data = request.json
    email = data['email']
    code = data['code']
    
    record = pending_verifications.get(email)
    
    if not record or record['code'] != code:
        return jsonify({"success": False, "message": "Invalid or expired code"}), 400
        
    action_type = record['type']
    
    if action_type == 'LOGIN':
        # OTP Correct -> Return existing user
        user = record['user_data']
        del pending_verifications[email]
        return jsonify({"success": True, "message": "Login Successful", "user": user})
        
    elif action_type == 'REGISTER':
        # OTP Correct -> Create new user
        new_user = record['user_data']
        users = load_json(USERS_FILE)
        users.append(new_user)
        save_json(USERS_FILE, users)
        del pending_verifications[email]
        return jsonify({"success": True, "message": "Account Created", "user": new_user})

    return jsonify({"success": False, "message": "Unknown error"}), 400

@app.route('/api/google-login', methods=['POST'])
def google_login():
    """
    Verify Google Token with Google Servers -> Login or Create User
    """
    data = request.json
    token = data.get('token')
    
    if not token:
        return jsonify({"success": False, "message": "No token provided"}), 400

    try:
        # 1. Verify token with Google
        google_url = f"https://oauth2.googleapis.com/tokeninfo?id_token={token}"
        res = requests.get(google_url)
        info = res.json()

        if 'error' in info:
            return jsonify({"success": False, "message": "Invalid Google Token"}), 400
        
        # 2. Extract Data
        email = info['email']
        name = info.get('name', 'Google User')
        picture = info.get('picture', '')

        # 3. Check / Create User
        users = load_json(USERS_FILE)
        existing_user = next((u for u in users if u['email'] == email), None)

        if existing_user:
            # Update avatar if missing
            if not existing_user.get('avatar'):
                existing_user['avatar'] = picture
                save_json(USERS_FILE, users)
            return jsonify({"success": True, "message": "Logged in via Google", "user": existing_user})

        new_user = {
            "name": name,
            "email": email,
            "password": "", 
            "avatar": picture,
            "balance": 0.00,
            "addresses": [],
            "orders": [],
            "cart": [],    
            "favorites": [],
            "is_verified": True, 
            "auth_method": "google"
        }
        users.append(new_user)
        save_json(USERS_FILE, users)
        return jsonify({"success": True, "message": "Account created via Google", "user": new_user})

    except Exception as e:
        print(f"Google Login Error: {e}")
        return jsonify({"success": False, "message": "Google verification failed"}), 500

# ======================================================
#  USER PROFILE ROUTES
# ======================================================

@app.route('/api/user/refresh', methods=['POST'])
def refresh_user():
    data = request.json
    email = data.get('email')
    users = load_json(USERS_FILE)
    for user in users:
        if user['email'] == email:
            return jsonify({"success": True, "user": user})
    return jsonify({"success": False, "message": "User not found"}), 404

@app.route('/api/upload-avatar', methods=['POST'])
def upload_avatar():
    if 'avatar' not in request.files: return jsonify({"success": False, "message": "No file"}), 400
    file = request.files['avatar']
    email = request.form.get('email')
    if file and email:
        safe_email = secure_filename(email)
        filename = f"avatar_{safe_email}_{int(time.time())}.jpg"
        filepath = os.path.join(app.config['UPLOAD_FOLDER'], filename)
        file.save(filepath)
        users = load_json(USERS_FILE)
        updated_user = None
        for user in users:
            if user['email'] == email:
                user['avatar'] = f"/static/uploads/{filename}"
                updated_user = user
                break
        if updated_user:
            save_json(USERS_FILE, users)
            return jsonify({"success": True, "user": updated_user})
    return jsonify({"success": False, "message": "Error uploading"}), 400

@app.route('/api/update-user-data', methods=['POST'])
def update_user_data():
    data = request.json
    target_email = data.get('current_email')
    
    # New fields to update
    new_name = data.get('name')
    new_email = data.get('new_email')
    new_addresses = data.get('addresses')
    new_phone = data.get('phone')
    new_cart = data.get('cart')          # <--- Added
    new_favorites = data.get('favorites') # <--- Added

    users = load_json(USERS_FILE)
    user_idx = None
    for i, u in enumerate(users):
        if u['email'] == target_email:
            user_idx = i
            break
            
    if user_idx is None:
        return jsonify({"success": False, "message": "User not found"}), 404
    
    # Update fields if they exist in the request
    if new_addresses is not None: users[user_idx]['addresses'] = new_addresses
    if new_phone: users[user_idx]['phone'] = new_phone
    if new_name: users[user_idx]['name'] = new_name
    
    # Save Cart & Favorites to JSON
    if new_cart is not None: users[user_idx]['cart'] = new_cart            # <--- Added
    if new_favorites is not None: users[user_idx]['favorites'] = new_favorites # <--- Added

    if new_email and new_email != target_email:
        if any(u['email'] == new_email for u in users):
            return jsonify({"success": False, "message": "Email already in use"}), 400
        users[user_idx]['email'] = new_email

    save_json(USERS_FILE, users)
    return jsonify({"success": True, "user": users[user_idx]})

# ======================================================
#  ADMIN ROUTES
# ======================================================

@app.route('/api/admin/login', methods=['POST'])
def admin_login():
    data = request.json
    if data.get('email') == 'admin@shop.com' and data.get('password') == 'admin123':
        return jsonify({"success": True, "token": "dummy-admin-token"})
    return jsonify({"success": False, "message": "Invalid Admin Credentials"}), 401

@app.route('/api/admin/data', methods=['GET'])
def get_admin_data():
    users = load_json(USERS_FILE)
    products = load_json(PRODUCTS_FILE, DEFAULT_PRODUCTS)
    for p in products:
        if 'status' not in p: p['status'] = 'In Stock'
        
    all_orders = []
    total_revenue = 0
    for user in users:
        if 'orders' in user:
            for order in user['orders']:
                order['customer_email'] = user['email']
                order['customer_name'] = user['name']
                order['customer_phone'] = user.get('phone', 'N/A')
                order['shipping_address'] = user['addresses'][0] if user.get('addresses') else 'N/A'
                if 'status' not in order: order['status'] = 'Pending'
                all_orders.append(order)
                total_revenue += order['total']
    
    all_orders.sort(key=lambda x: x['id'], reverse=True)
    
    return jsonify({
        "products": products, 
        "orders": all_orders,
        "users": users,
        "stats": { "users": len(users), "orders": len(all_orders), "revenue": total_revenue }
    })

@app.route('/api/admin/save-product', methods=['POST'])
def save_product():
    data = request.json
    products = load_json(PRODUCTS_FILE, DEFAULT_PRODUCTS)
    if 'id' in data and data['id']:
        for p in products:
            if p['id'] == int(data['id']):
                p['name'] = data['name']
                p['category'] = data['category']
                p['price'] = float(data['price'])
                p['image'] = data['image']
                p['status'] = data.get('status', 'In Stock')
                save_json(PRODUCTS_FILE, products)
                return jsonify({"success": True, "message": "Product Updated"})
    new_product = {
        "id": int(time.time()),
        "name": data['name'], 
        "category": data['category'],
        "price": float(data['price']), 
        "image": data['image'],
        "status": data.get('status', 'In Stock')
    }
    products.append(new_product)
    save_json(PRODUCTS_FILE, products)
    return jsonify({"success": True, "message": "Product Added"})

@app.route('/api/admin/delete-product', methods=['POST'])
def delete_product():
    product_id = request.json.get('id')
    products = load_json(PRODUCTS_FILE, DEFAULT_PRODUCTS)
    products = [p for p in products if p['id'] != product_id]
    save_json(PRODUCTS_FILE, products)
    return jsonify({"success": True, "message": "Product Deleted"})

@app.route('/api/admin/create-user', methods=['POST'])
def admin_create_user():
    data = request.json
    users = load_json(USERS_FILE)
    if any(u['email'] == data['email'] for u in users):
        return jsonify({"success": False, "message": "Email already exists"}), 400
    
    new_user = {
        "name": data['name'], "email": data['email'], "password": data['password'],
        "phone": data.get('phone', ''), "avatar": None, "balance": 0.0, "addresses": [], "orders": [],
        "is_verified": True 
    }
    users.append(new_user)
    save_json(USERS_FILE, users)
    return jsonify({"success": True, "message": "User Created Successfully"})

@app.route('/api/admin/save-user', methods=['POST'])
def admin_save_user():
    data = request.json
    original_email = data.get('original_email')
    users = load_json(USERS_FILE)
    for user in users:
        if user['email'] == original_email:
            user['name'] = data['name']
            user['email'] = data['email']
            user['phone'] = data.get('phone', '')
            if data.get('password'): user['password'] = data['password']
            save_json(USERS_FILE, users)
            return jsonify({"success": True, "message": "User Updated"})
    return jsonify({"success": False, "message": "User not found"}), 404

@app.route('/api/admin/delete-user', methods=['POST'])
def delete_user():
    email = request.json.get('email')
    users = load_json(USERS_FILE)
    initial_len = len(users)
    users = [u for u in users if u['email'] != email]
    if len(users) < initial_len:
        save_json(USERS_FILE, users)
        return jsonify({"success": True, "message": "User Deleted"})
    return jsonify({"success": False, "message": "User not found"}), 404

@app.route('/api/admin/update-status', methods=['POST'])
def update_status():
    data = request.json
    order_id = data.get('order_id')
    new_status = data.get('status')
    users = load_json(USERS_FILE)
    found = False
    for user in users:
        if 'orders' in user:
            for order in user['orders']:
                if order['id'] == order_id:
                    order['status'] = new_status
                    found = True
                    break
        if found: break
    if found:
        save_json(USERS_FILE, users)
        return jsonify({"success": True, "message": "Status Updated"})
    return jsonify({"success": False, "message": "Order not found"}), 404

# ======================================================
#  CHECKOUT
# ======================================================
@app.route('/api/checkout', methods=['POST'])
def checkout():
    data = request.json
    cart = data.get('cart', [])
    email = data.get('email')
    total = sum(item['price'] * item['quantity'] for item in cart)
    
    users = load_json(USERS_FILE)
    for user in users:
        if user['email'] == email:
            if not user.get('addresses') or len(user['addresses']) == 0:
                return jsonify({"success": False, "message": "No delivery address found."}), 400
            
            order = {
                "id": int(time.time()), 
                "date": datetime.datetime.now().strftime("%Y-%m-%d %H:%M"),
                "total": total, 
                "status": "Pending", 
                "items": cart
            }
            
            if 'orders' not in user: user['orders'] = []
            user['orders'].insert(0, order)
            
            save_json(USERS_FILE, users)
            send_telegram_notification(order, email, user['addresses'][0])
            
            return jsonify({"success": True, "message": "Order Placed!", "user": user, "orderId": order['id']})
    
    return jsonify({"success": False, "message": "User not found"}), 404

# ======================================================
#  CHANGE PASSWORD ROUTES
# ======================================================

@app.route('/api/request-password-otp', methods=['POST'])
def request_password_otp():
    """
    Security Step 1: Send OTP to the logged-in user's email
    """
    data = request.json
    email = data.get('email')
    
    users = load_json(USERS_FILE)
    user = next((u for u in users if u['email'] == email), None)
    
    if not user:
        return jsonify({"success": False, "message": "User not found"}), 404
        
    # Generate OTP
    code = str(random.randint(100000, 999999))
    
    # Store OTP with 'CHANGE_PASS' type
    pending_verifications[email] = {
        "code": code,
        "type": "CHANGE_PASS",
        "timestamp": time.time()
    }
    
    success = send_email_code(email, code)
    
    if success:
        return jsonify({"success": True, "message": "Verification code sent"})
    else:
        # Debug fallback
        print(f"⚠️ EMAIL FAILED. DEBUG CODE: {code}")
        return jsonify({"success": True, "message": "Code sent (Check console)"})

@app.route('/api/change-password', methods=['POST'])
def change_password():
    """
    Security Step 2: Verify OTP and Update Password
    """
    data = request.json
    email = data.get('email')
    code = data.get('code')
    new_password = data.get('new_password')
    
    if not new_password or len(new_password) < 6:
        return jsonify({"success": False, "message": "Password must be at least 6 chars"}), 400

    # Verify OTP
    record = pending_verifications.get(email)
    if not record or record['code'] != code or record['type'] != 'CHANGE_PASS':
        return jsonify({"success": False, "message": "Invalid or expired code"}), 400
    
    # Update Password in JSON
    users = load_json(USERS_FILE)
    updated = False
    for user in users:
        if user['email'] == email:
            user['password'] = new_password
            updated = True
            break
            
    if updated:
        save_json(USERS_FILE, users)
        del pending_verifications[email] # Clear OTP
        return jsonify({"success": True, "message": "Password updated successfully"})
    
    return jsonify({"success": False, "message": "User not found"}), 404

if __name__ == '__main__':
    app.run(debug=True, port=8080)