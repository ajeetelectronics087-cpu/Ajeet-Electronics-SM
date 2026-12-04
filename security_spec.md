# Security Specification — Ajeet Electronics SM

## 1. Data Invariants
1. **Verified Authentication Required**: Every read or write requires an authenticated user with `request.auth.token.email_verified == true`.
2. **Primary Admin & Trusted Registry**: Only `ajeetelectronics087@gmail.com` (verified) is bootstrapped as Primary Admin; additional admins must exist in `/admins/{uid}` and can only be managed by Admins.
3. **No Self-Assigned Privileges**: Non-admin users creating `/users/{uid}` must have `uid == request.auth.uid`, `role == 'Staff'`, `approved == false`, and `status == 'pending'`. They cannot update `role`, `approved`, `status`, `uid`, `email`, or `createdAt`.
4. **PII Isolation**: `/users/{uid}` contains PII (`email`, `mobile`) and can only be read by the document owner (`uid == request.auth.uid`) or an Admin (`isAdmin()`).
5. **Approved Team Access for Inventory**: Only Admins or approved Staff (`approved == true && status == 'approved'`) can read or record `/products`, `/history`, and `/vendors`.
6. **Atomic Product-History Sync**: Every `/history/{historyId}` creation must reference a `/products/{productId}` document that exists after the batch/transaction commits (`existsAfter`), preventing orphaned transaction records.
7. **Admin-Only Destructive & Sensitive Controls**: Only Admins can delete products, history entries, vendors, users, approve/reject staff, manage `/reuseNumbers`, or edit `/settings/companyProfile`.
8. **Strict Schema & Volumetric Bounds**: All fields match `firebase-blueprint.json` `maxLength` and `pattern` rules; no unknown ghost fields are permitted; timestamps (`createdAt`, `updatedAt`) strictly enforce `request.time`.
9. **Branch Isolation Integrity**: `branch` on `/products`, `/history`, `/vendors`, and `/branchStats` is strictly constrained to `'gursahaiganj'` or `'kanpur'`, and `/settings/companyProfile` Kanpur fields adhere to strict string length bounds.
10. **Indexed Summary & Search Bounds**: `searchTokens` arrays are capped (`<= 60` on products, `<= 45` on history, `<= 30` on vendors) with bounded item lengths, and `/branchStats/{branchId}` allows only valid branch IDs (`gursahaiganj`, `kanpur`) with `allow delete: if false` and non-negative numeric bounds.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unverified Admin Email Spoof**: Token with `email: "ajeetelectronics087@gmail.com"`, `email_verified: false` reading `/users` -> `PERMISSION_DENIED`.
2. **Self-Promotion on User Create**: Staff signing up with `{ role: "Admin", approved: true, status: "approved" }` in `/users/{uid}` -> `PERMISSION_DENIED`.
3. **Staff Self-Approval Update**: Pending staff updating `{ approved: true, status: "approved" }` on their own `/users/{uid}` -> `PERMISSION_DENIED`.
4. **Ghost Field Shadow Update**: Updating `/products/{id}` with an extra `{ isVerified: true }` field -> `PERMISSION_DENIED`.
5. **PII Cross-Read**: Staff A calling `getDoc(/users/staffB)` -> `PERMISSION_DENIED`.
6. **Unapproved Staff Inventory Write**: Pending staff creating a `/products/{id}` or `/history/{id}` -> `PERMISSION_DENIED`.
7. **Staff Deleting Product**: Approved staff calling `deleteDoc(/products/{id})` -> `PERMISSION_DENIED`.
8. **ID Poisoning Attack**: Writing `/products/invalid$id*longer_than_128_chars...` -> `PERMISSION_DENIED`.
9. **Array / String Overflow (Denial of Wallet)**: Writing a product with 10,000-character `brand`, >500 `serials`, or >60 `searchTokens` -> `PERMISSION_DENIED`.
10. **Orphaned History Record**: Creating `/history/{id}` pointing to non-existent `productId` -> `PERMISSION_DENIED`.
11. **Fake Client Timestamp**: Creating `/products/{id}` or `/branchStats/{id}` with backdated `createdAt` / `updatedAt` instead of `request.time` -> `PERMISSION_DENIED`.
12. **Staff Modifying Company Profile or Deleting BranchStats**: Approved staff updating `/settings/companyProfile` or anyone deleting `/branchStats/{id}` -> `PERMISSION_DENIED`.
