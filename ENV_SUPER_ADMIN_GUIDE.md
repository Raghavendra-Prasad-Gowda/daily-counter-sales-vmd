# Environment-Based Super Admin Configuration

## Overview
Your application now automatically creates and maintains a super admin account based on environment variables. This ensures you always have access to the system with your preferred credentials.

## How It Works

### Automatic Seeding
Every time the server starts, it will:
1. Check if the super admin user exists
2. If exists: Update the password to match the environment variable
3. If not exists: Create a new super admin user
4. Ensure the user has `is_super_admin: true` and `role: admin`

### Environment Variables

Add these to your `.env` file:

```env
# Super Admin Configuration
SUPER_ADMIN_USERNAME=raghavendraprasadr
SUPER_ADMIN_PASSWORD=your_secure_password_here
SUPER_ADMIN_EMAIL=raghavendraprasadr@example.com
```

#### Variable Details

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `SUPER_ADMIN_USERNAME` | No | `raghavendraprasadr` | Username for the super admin account |
| `SUPER_ADMIN_PASSWORD` | **YES** | None | Password for the super admin account |
| `SUPER_ADMIN_EMAIL` | No | `raghavendraprasadr@example.com` | Email for the super admin account |

⚠️ **IMPORTANT**: `SUPER_ADMIN_PASSWORD` is **required**. The server will fail to start if this is not set.

## Setup Instructions

### 1. Update Your .env File

Open `/server/.env` and add:

```env
SUPER_ADMIN_USERNAME=raghavendraprasadr
SUPER_ADMIN_PASSWORD=YourSecurePassword123!
SUPER_ADMIN_EMAIL=your.email@example.com
```

### 2. Restart the Server

The super admin will be automatically created/updated on server startup:

```bash
cd server
npm start
```

You should see output like:
```
Server is running on port 5001
🔐 Seeding Super Admin...
   Username: raghavendraprasadr
✅ Super admin user created successfully

👑 Super Admin Details:
┌─────────┬────┬────────────────────┬─────────────────────────┬─────────┬────────────────┬───────────┐
│ (index) │ id │ username           │ email                   │ role    │ is_super_admin │ is_active │
├─────────┼────┼────────────────────┼─────────────────────────┼─────────┼────────────────┼───────────┤
│ 0       │ 1  │ 'raghavendraprasadr'│ 'your.email@example.com'│ 'admin' │ true           │ true      │
└─────────┴────┴────────────────────┴─────────────────────────┴─────────┴────────────────┴───────────┘

🎉 Super admin seeding completed successfully!
   You can now login with username: raghavendraprasadr
```

### 3. Login

Navigate to http://localhost:5173 and login with:
- **Username**: `raghavendraprasadr` (or whatever you set)
- **Password**: The password you set in `.env`

## Manual Seeding

You can also manually run the seed script:

```bash
cd server
node scripts/seed-super-admin.js
```

This is useful if you want to:
- Reset your super admin password
- Verify the super admin exists
- Update super admin details

## Security Best Practices

### 1. Use a Strong Password
```env
# ❌ Bad
SUPER_ADMIN_PASSWORD=admin123

# ✅ Good
SUPER_ADMIN_PASSWORD=Xy9$mK2#pL8@vN4!qR7
```

### 2. Never Commit .env Files
The `.env` file is already in `.gitignore`. Never commit it to version control.

### 3. Use Different Passwords Per Environment
```env
# Development
SUPER_ADMIN_PASSWORD=dev_password_123

# Production (use a much stronger password)
SUPER_ADMIN_PASSWORD=Pr0d_$ecur3_P@ssw0rd!2024
```

### 4. Rotate Passwords Regularly
To change your super admin password:
1. Update `SUPER_ADMIN_PASSWORD` in `.env`
2. Restart the server
3. The password will be automatically updated

## Features

### ✅ Password Synchronization
If you change `SUPER_ADMIN_PASSWORD` in `.env` and restart the server, the password in the database will be automatically updated.

### ✅ Guaranteed Access
You will always have a super admin account, even if:
- The database is reset
- All other admins are deleted
- You forget other admin credentials

### ✅ Consistent Credentials
Your super admin credentials are defined in one place (`.env`) and automatically applied.

### ✅ No Manual Database Changes
No need to run SQL commands or use database tools to create/update the super admin.

## Troubleshooting

### Server Won't Start
**Error**: `SUPER_ADMIN_PASSWORD environment variable is not set!`

**Solution**: Add `SUPER_ADMIN_PASSWORD` to your `.env` file:
```env
SUPER_ADMIN_PASSWORD=your_password_here
```

### Can't Login
1. **Check the server logs** - Verify the super admin was created on startup
2. **Verify credentials** - Make sure you're using the exact username and password from `.env`
3. **Manual seed** - Run `node scripts/seed-super-admin.js` to verify

### Password Not Updating
1. **Restart the server** - Password only updates on server startup
2. **Check .env file** - Ensure you saved the changes
3. **Check for typos** - Variable names are case-sensitive

## User Roles Summary

After implementing this feature, your system has:

1. **Super Admin** (You - `raghavendraprasadr`)
   - Automatically created from environment variables
   - Can create/promote other admins
   - Full system access
   - Identified by 🛡️ shield icon

2. **Regular Admin**
   - Can manage users (except creating admins)
   - Can manage products, inventory, reports
   - Cannot create other admins

3. **Salesperson**
   - Can manage sales-related tasks
   - Limited access
   - Identified by blue badge

4. **User** (Store Manager)
   - Can manage daily inventory
   - Basic operational access
   - Identified by green badge

## Example .env File

```env
# Database
DATABASE_URL=postgresql://user:pass@localhost:5432/daily_sales_counter

# JWT
JWT_SECRET=your_jwt_secret_change_in_production

# Server
PORT=5001
NODE_ENV=development
CLIENT_URL=http://localhost:5173

# Super Admin (automatically created/updated on startup)
SUPER_ADMIN_USERNAME=raghavendraprasadr
SUPER_ADMIN_PASSWORD=MySecurePassword123!
SUPER_ADMIN_EMAIL=raghavendraprasadr@example.com
```

## Related Files

- `/server/scripts/seed-super-admin.js` - Seeding script
- `/server/index.js` - Server startup (calls seed script)
- `/server/.env` - Your environment configuration
- `/server/.env.example` - Example configuration template

## Next Steps

1. ✅ Add super admin credentials to `.env`
2. ✅ Restart the server
3. ✅ Login with your credentials
4. ✅ Create additional admin users as needed
5. ✅ Store your `.env` file securely (never commit it!)
