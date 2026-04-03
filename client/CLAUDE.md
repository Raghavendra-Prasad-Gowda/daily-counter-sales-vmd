# CLAUDE.md — Client

React 19 frontend for the Daily Sales Counter. Built with Vite, Tailwind CSS, React Router, and Axios. Runs on port 5173 in dev.

---

## Route Tree (`src/App.jsx`)

```
/login                        — public, Login page
/                             — ProtectedRoute (any logged-in user)
  index                       — Dashboard
  /inventory                  — DailyInventory (salesperson + admin)
  /aggregated                 — AdminRoute → AggregatedInventory
  /breakdown                  — AdminRoute → SalespersonBreakdown
  /products                   — AdminRoute → Products
  /categories                 — AdminRoute → Categories
  /rates                      — AdminRoute → Rates
  /users                      — AdminRoute → Users
  /reports                    — AdminRoute → Reports
  /settings                   — ProtectedRoute (any logged-in user)
```

**`ProtectedRoute`**: Shows `<PageLoader />` while `loading`, redirects to `/login` if `user` is null.
**`AdminRoute`**: Shows `<PageLoader />` while `loading`, redirects to `/` if user is null or `user.role !== 'admin'`.

All authenticated routes render inside `<Layout />` (sidebar + nav wrapper).

---

## Auth System (`src/context/AuthContext.jsx` + `src/api/axios.js`)

### AuthContext State
```js
const { user, login, logout, loading } = useAuth();
```
| Property | Type | Description |
|----------|------|-------------|
| `user` | `object \| null` | Decoded user object from localStorage (`id`, `username`, `role`, `is_super_admin`, etc.) |
| `loading` | `boolean` | True while restoring session from localStorage on mount |
| `login(username, password)` | `async fn` | Calls `POST /api/auth/login`, stores `accessToken` + user in localStorage, sets `user` state |
| `logout()` | `async fn` | Calls `POST /api/auth/logout`, clears localStorage, sets `user = null` |

### Session Restore (on page reload)
- Reads `token` and `user` from localStorage
- Decodes JWT payload via `atob(token.split('.')[1])`
- If `payload.exp * 1000 < Date.now()` → clears localStorage (expired)
- If valid → restores `user` state without a network call

### Login Response Shape
```js
{ accessToken, id, username, role, is_super_admin, shift_id, ... }
```
`accessToken` is stored separately in localStorage; the rest stored as `user`.

### Axios Instance (`src/api/axios.js`)
- Base URL: `VITE_API_URL` env var (defaults to `http://localhost:5001`)
- Timeout: 90 seconds (handles Render cold starts)
- `withCredentials: true` (sends httpOnly cookie where browser allows)
- **Request interceptor**: Reads `localStorage.getItem('token')` → sets `Authorization: Bearer <token>`
- **Response interceptor**: On `401` or `403 + "No token provided!"` → clears localStorage, redirects to `/login`. Does NOT redirect on `403 "Require Admin Role!"` (that's a valid logged-in user hitting an admin route)

---

## Pages (`src/pages/`)

### `Login.jsx` — `/login`
Public. Username + password form. Calls `AuthContext.login()`. Handles Render cold-start timeout with friendly message. Redirects to `/` on success.

### `Dashboard.jsx` — `/`
Accessible to all authenticated users. Shows overview/summary of recent activity. Entry point after login.

### `DailyInventory.jsx` — `/inventory`
Main inventory entry page. Available to salespersons and admins.
- Loads products and current shift's inventory for selected date
- Date picker limited to today and past (no future dates)
- Auto-selects today's date using `getIndiaDate()`
- Renders `<InventoryForm />` for data entry
- Polls shift lock status every 60 seconds to detect if admin has locked the shift
- Salespersons only see their own shift's data
- Admins can view any date/user

### `AggregatedInventory.jsx` — `/aggregated`
Admin only. Shows all shifts' inventory aggregated per product for a selected date.
- Calls `GET /api/inventory/daily/:date/aggregate`
- Displays per-shift stock columns (5AM, 12PM, 3PM) side by side
- Includes shift lock controls per shift

### `SalespersonBreakdown.jsx` — `/breakdown`
Admin only. Sales breakdown per salesperson for a date.
- Calls `GET /api/inventory/daily/:date/shifts-summary`
- Filterable by salesperson
- Shows opening stock, received, sold, night stock per product per person
- Hides 3PM/route-return columns for evening shift

### `Products.jsx` — `/products`
Admin only. Full CRUD for products.
- Lists all products grouped by category
- Drag-and-drop reordering via `dnd-kit` (`SortableComponents`)
- Category-aware pagination via `CategoryNavigator`
- Create / edit / soft-delete via modals
- Calls: `GET /api/products`, `POST`, `PUT /:id`, `DELETE /:id`, `PATCH /reorder`

### `Categories.jsx` — `/categories`
Admin only. Full CRUD for categories.
- Drag-and-drop reordering
- Creating a category cascades its `is_active` to products on deactivation
- Calls: `GET /api/categories`, `POST`, `PUT /:id`, `DELETE /:id`, `PATCH /reorder`

### `Rates.jsx` — `/rates`
Admin only. Manage purchase and selling prices per product with effective dates.
- Historical rate entries viewable by admins
- Non-admins only see current rates
- Calls: `GET /api/rates`, `POST`, `PUT /:id`, `DELETE /:id`

### `Users.jsx` — `/users`
Admin only. User management.
- List all users with role and shift assignment
- Edit role, shift, active status
- Reset password (admin action)
- Delete user (cannot delete super-admin)
- Calls: `GET /api/users`, `PUT /:id`, `POST /:id/reset-password`, `DELETE /:id`

### `Reports.jsx` — `/reports`
Admin only. Financial reports with print support.
- Two tabs: **Counter Sales Report** (daily/range) and **Salesperson Report**
- Date range picker; defaults to yesterday (future dates disabled)
- Shows total sales, profit, stock movement per product
- Calls: `GET /api/reports/daily/:date`, `GET /api/reports/daily/:from/:to`, `GET /api/reports/salespersons/:from/:to`

### `Settings.jsx` — `/settings`
All authenticated users. Profile + app settings.
- Update username and mobile number
- Change password (requires current password)
- Admins also see app settings (key-value pairs)
- Calls: `GET /api/settings/profile`, `PUT /api/settings/profile`, `POST /api/settings/change-password`, `GET /api/settings/app`, `PUT /api/settings/app`

---

## Components (`src/components/`)

### `Layout.jsx`
Main app shell. Wraps all authenticated pages.
- Renders sidebar navigation with links based on `user.role`
- Admin sees: Dashboard, Inventory, Aggregated, Breakdown, Products, Categories, Rates, Users, Reports, Settings
- Salesperson sees: Dashboard, Inventory, Settings
- Renders `<Outlet />` for child routes
- Handles mobile responsive nav (hamburger menu)

### `InventoryForm.jsx`
Core data-entry form for daily inventory. Used inside `DailyInventory.jsx`.
- Renders a table row per product
- Which stock field is shown depends on the user's shift
- Tracks unsaved changes, warns before navigation
- Submit triggers `POST /api/inventory/daily`
- Disabled when shift is locked

### `Notification.jsx`
Toast notification component.
- Props: `message`, `type` (`success` | `error` | `warning` | `info`), `onClose`
- Auto-dismisses after a timeout
- Usage: pass `setNotification({ message, type })` from parent state

### `ConfirmationModal.jsx`
Reusable confirm/cancel dialog.
- Props: `title`, `message`, `onConfirm`, `onCancel`, `confirmText?`, `cancelText?`
- Used for destructive actions (delete user, delete product, etc.)

### `PageLoader.jsx`
Full-page centered spinner. Shown while `AuthContext.loading` is true or during route transitions.

### `ErrorBoundary.jsx`
React error boundary wrapping the entire app. Renders a fallback UI on uncaught render errors instead of a blank screen.

### `SortableComponents.jsx`
Drag-and-drop reordering UI using `@dnd-kit/core` and `@dnd-kit/sortable`.
- Used in `Products.jsx` and `Categories.jsx`
- Emits reordered list on drag end → parent calls PATCH `/reorder`

### `CategoryNavigator.jsx`
Sidebar/tab component for navigating products by category.
- Used in `Products.jsx`
- Highlights active category, scrolls product list to category section

---

## Date Utilities (`src/utils/dateUtils.js`)

Always use these — never `new Date()` directly for date display/defaults.

| Function | Returns | Description |
|----------|---------|-------------|
| `getIndiaDate()` | `"YYYY-MM-DD"` | Today's date in `Asia/Kolkata` timezone |
| `getYesterday()` | `"YYYY-MM-DD"` | Yesterday's date in `Asia/Kolkata` timezone |
| `formatDateDisplay(dateString, options?)` | `string` | Human-readable date (e.g. "Monday, April 3, 2026") using `en-US` locale |

---

## Constants (`src/utils/constants.js`)

| Constant | Value | Purpose |
|----------|-------|---------|
| `MIN_PASSWORD_LENGTH` | `8` | Mirror of server constant; used in client-side form validation |

---

## Styling Conventions (Tailwind CSS)

- **Mobile-first**: all layouts start small, scale up with `md:` / `lg:` breakpoints
- **Color palette**:
  - Primary blue: `blue-600` / `blue-700` (buttons, links, active states)
  - Success: `green-600` / `green-100`
  - Error/danger: `red-600` / `red-100`
  - Warning: `yellow-600` / `yellow-100`
  - Neutral: `gray-50` bg, `gray-700` text, `gray-200` borders
- **Tables**: `min-w-full divide-y divide-gray-200`, `thead bg-gray-50`, `tbody divide-y divide-gray-200`
- **Buttons**: `px-4 py-2 rounded-md font-medium text-sm` base; primary = `bg-blue-600 text-white hover:bg-blue-700`
- **Inputs**: `border border-gray-300 rounded-md px-3 py-2 text-sm focus:ring-blue-500 focus:border-blue-500`
- **Cards**: `bg-white rounded-lg shadow p-6`
- **Locked row highlight**: salesman entries with locked/finalized sheet use bolder font weight

---

## Common Patterns

### Loading + Error State
```jsx
const [loading, setLoading] = useState(true);
const [error, setError] = useState(null);
const [notification, setNotification] = useState(null);

// In useEffect fetch:
try {
    setLoading(true);
    const res = await api.get('/api/...');
    setData(res.data);
} catch (err) {
    setError(err.response?.data?.message || 'Failed to load data');
} finally {
    setLoading(false);
}

// Render:
if (loading) return <PageLoader />;
if (error) return <div className="text-red-600">{error}</div>;
```

### Form Submission
```jsx
const handleSubmit = async (e) => {
    e.preventDefault();
    try {
        await api.post('/api/...', formData);
        setNotification({ message: 'Saved successfully', type: 'success' });
    } catch (err) {
        setNotification({ message: err.response?.data?.message || 'Save failed', type: 'error' });
    }
};
```

### Confirmation Before Destructive Action
```jsx
const [confirmModal, setConfirmModal] = useState(null);

// Trigger:
setConfirmModal({ title: 'Delete Product', message: 'Are you sure?', onConfirm: () => handleDelete(id) });

// Render:
{confirmModal && <ConfirmationModal {...confirmModal} onCancel={() => setConfirmModal(null)} />}
```

### API Call via Axios Instance
Always use the shared instance, never create a new axios instance:
```js
import api from '../api/axios';
const res = await api.get('/api/products');
```
