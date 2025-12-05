# Super Admin Feature

## Overview
This feature implements a hierarchical admin system where only **Super Admins** have the authority to create and promote users to admin roles.

## User Roles

### 1. **User (Store Manager)**
- Can manage daily inventory
- Can view reports
- Cannot access admin features

### 2. **Admin**
- All user permissions
- Can manage users (create, edit, delete regular users)
- Can manage products, categories, and rates
- Can lock/unlock inventory
- **Cannot create or promote other admins**

### 3. **Super Admin**
- All admin permissions
- **Can create and promote users to admin role**
- Can manage all aspects of the system

## Database Schema Changes

Added `is_super_admin` field to the `User` model:

```prisma
model User {
  id                Int              @id @default(autoincrement())
  username          String           @unique
  password_hash     String
  email             String?
  role              String           @default("user")
  is_super_admin    Boolean          @default(false)  // NEW FIELD
  is_active         Boolean          @default(true)
  created_at        DateTime         @default(now())
  updated_at        DateTime         @updatedAt
  // ... relations
}
```

## Backend Changes

### 1. **Middleware** (`middleware/auth.middleware.js`)
- Added `isSuperAdmin` middleware to check for super admin privileges
- Updated `verifyToken` to include `isSuperAdmin` flag in request

### 2. **Auth Controller** (`controllers/auth.controller.js`)
- Updated `login` to include `is_super_admin` in JWT token
- Updated `register` to check super admin permission when creating admin users
- Added `role` parameter support in registration

### 3. **Users Controller** (`controllers/users.controller.js`)
- Added super admin check in `updateUser` when promoting to admin role
- Updated `getAllUsers` to include `is_super_admin` in response

### 4. **Auth Routes** (`routes/auth.routes.js`)
- Protected `/register` endpoint with admin authentication

## Frontend Changes

### 1. **Users Page** (`pages/Users.jsx`)
- Added super admin badge (shield icon) in user list
- Role dropdown now only shows "Admin" option to super admins
- Added helper text explaining super admin requirement
- Updated form submission to include role field

### 2. **Auth Context** (`context/AuthContext.jsx`)
- Already stores `isSuperAdmin` from login response (no changes needed)

## How to Promote a User to Super Admin

Super admin status can only be set through database scripts for security reasons.

### Method 1: Promote Existing Admins
```bash
cd server
node scripts/promote-super-admin.js
```

This script promotes all existing admin users to super admin.

### Method 2: Promote Specific User
Create a custom script or use Prisma Studio:

```javascript
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function promoteUser(username) {
    await prisma.user.update({
        where: { username },
        data: { 
            role: 'admin',
            is_super_admin: true 
        }
    });
}

promoteUser('your-username');
```

### Method 3: Using Prisma Studio
```bash
cd server
npx prisma studio
```

Then manually edit the user record to set `is_super_admin` to `true`.

## Security Features

1. **Backend Validation**: Even if frontend is bypassed, backend validates super admin permission
2. **JWT Token**: Super admin status is encoded in JWT token
3. **No UI for Super Admin Promotion**: Prevents accidental or malicious promotion
4. **Protected Register Endpoint**: Only admins can create users
5. **Role-based Checks**: Both create and update operations check permissions

## Testing the Feature

### As Super Admin:
1. Login with super admin account
2. Go to Users page
3. Click "Add User"
4. You should see "Admin" option in role dropdown
5. Create an admin user
6. Edit existing user and promote to admin

### As Regular Admin:
1. Login with regular admin account
2. Go to Users page
3. Click "Add User"
4. You should NOT see "Admin" option in role dropdown
5. You should see message: "Only super admins can create admin users"
6. Try to edit a user and change role to admin - should fail with error

### As Regular User:
1. Login with regular user account
2. You should not see "Users" menu option
3. Direct access to `/users` should redirect to login/dashboard

## Migration

The database migration was created and applied:
```
migrations/20251205120322_add_super_admin_field/migration.sql
```

## API Endpoints

### POST `/api/auth/register` (Admin only)
Create a new user. Only super admins can set `role: "admin"`.

**Request:**
```json
{
  "username": "newuser",
  "email": "user@example.com",
  "password": "password123",
  "role": "user" // or "admin" (super admin only)
}
```

### PUT `/api/users/:id` (Admin only)
Update user. Only super admins can set `role: "admin"`.

**Request:**
```json
{
  "username": "updateduser",
  "email": "updated@example.com",
  "role": "admin", // super admin only
  "is_active": true
}
```

## Error Messages

- `"Only super admins can create admin users"` - Attempting to create admin without super admin privilege
- `"Only super admins can create or promote admin users"` - Attempting to promote user to admin
- `"Require Super Admin Role!"` - Accessing super-admin-only endpoint

## Future Enhancements

Potential improvements:
1. Add audit logging for admin promotions
2. Add email notifications when users are promoted to admin
3. Add ability for super admins to demote admins
4. Add super admin dashboard with admin activity monitoring
5. Add multi-factor authentication for super admin accounts
