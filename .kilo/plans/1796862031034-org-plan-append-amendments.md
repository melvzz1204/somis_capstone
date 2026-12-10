# Dues collections: replace Delete with Close

## Goal

Replace the permanent Delete action for archived dues collections with a terminal **Close** action. Closing keeps the collection and every payment record for audit, grays the card in staff and student views, stops new payments, and removes the collection from clearance requirements.

## Decisions

- Close sets the existing `status: "closed"` and keeps the Fee document.
- Existing `Payment`, `Transaction`, and `StudentFeeArchive` rows are never deleted by Close.
- Close also sets `treasurerArchived: true` so the collection stays in the Archived tab.
- Closed is terminal in this change: no Restore, no Edit, no Delete, no new payments.
- Closed collections no longer block clearance.
- Archive and Restore remain available for archived collections that are not closed.
- The permanent Delete route and all Delete buttons are removed from the dues collection flow.

## Data model

`backend/src/models/Fee.js`

- Add:
  - `closedAt: Date`
  - `closedBy: { type: ObjectId, ref: "User" }`
- Keep the existing `status` enum and `treasurerArchived` field.

## Backend

`backend/src/controllers/feeController.js`

1. Add `closeFee`:
   - Find the fee by `_id` and `req.user.organization`.
   - Return 404 when missing.
   - Return 409 when already closed.
   - Set `status = "closed"`, `treasurerArchived = true`, `closedAt = new Date()`, `closedBy = req.user._id`.
   - Save, call `markDuesSeen(req.user._id)`, return `{ success: true, message: "Dues collection closed. Payment records are kept for audit.", data: fee }`.
2. Remove `deleteFee` and its export.
3. `archiveFee`: reject a fee that is already closed with 409.
4. `restoreFee`: reject a closed fee with 409 "Closed collections cannot be restored." Keep restore for non-closed archived fees.
5. `updateFee`: reject closed and archived collections.
6. `updateFeeDueDate`: reject closed collections in addition to the existing archived check.
7. `reviewFee`: reject closed and archived collections.
8. `getFees`:
   - Member view: change `query.status` to include `"closed"` so students still see the grayed card and their payment history.
   - Staff archived view: closed fees are returned through the existing `includeArchived=true` path.
9. `getClearanceFees`: add `status: { $ne: "closed" }` to the fee query.
10. `createFee` and `createDirectFee` duplicate-collection guard: treat `closed` like `archived` in the `status` exclusion so a replacement collection can be created for the same dues type and academic year. The closed collection remains for audit.

`backend/src/routes/feeRoutes.js`

- Add `PATCH /:id/close`, protected and `authorize("org_admin")`.
- Remove `DELETE /:id` and the `deleteFee` import.

No changes needed for payment creation because the existing queries already require `status: "active"`:

- `paymentController.createPayment`
- `paymentController.createBulkPayment`
- `paymentController.recordBulkCashPayments`
- `paymentController.recordStudentBulkCashPayments`
- `paymentController.recordCashPayment`
- `classCollectionController.listCollectibleFees`
- `classCollectionController.recordClassPayment`

Also already handled:

- `feeTargetSync.addMemberToActiveFees` and `removeMemberFromFeeTargets` exclude closed.
- `getBorrowingSources` and `isBorrowingSourceEligible` exclude closed.
- `verifyBatchPdf` may still verify payments created before close. Keep that for audit.

## Frontend

`frontend/src/pages/orgDashboard.jsx`

- Replace `handleDeleteFee` with `handleCloseFee`:
  - Confirm with `confirmDialog`.
  - Message: closing stops new payments and grays the collection, but keeps payment records for audit.
  - Confirm label: "Close collection", tone: "warning".
  - Call `PATCH /fees/:id/close`, update the fee in state, show a success toast.
- Archived card actions:
  - Non-closed archived fee: show **Restore** and **Close**.
  - Closed fee: no Restore, Close, Edit, Delete, or due-date action.
- Card styling: when `fee.status === "closed"`, apply a grayed style such as `bg-slate-100/80 opacity-80` and show the existing **Closed** status badge.
- Remove the Delete handler and button.
- Update the archived empty-state text to mention closed collections instead of deletion.

`frontend/src/component/organization-main/treasurerDashboard.jsx`

- Replace `handleDeleteFee` with the same close flow and confirmation.
- Archived non-closed card: Restore and Close.
- Closed card: grayed, "Closed" badge, no actions.
- Remove the Delete handler and button.

`frontend/src/component/organization-main/studentDashboard.jsx`

- Member dues card:
  - If `fee.status === "closed"`, apply grayed card styling and add a **Closed** badge.
  - Pay button label becomes **Closed** and stays disabled. `canPay` already requires `status === "active"`.
  - Keep the payment tracker and payment history visible for audit.
- `activeFeeCount` and `bulkEligibleFees` already ignore non-active fees. No change.
- Closed fees must not trigger due-date reminders or unpaid prompts.

`frontend/src/component/organization-main/dueDateNotice.jsx`

- Return `null` when `fee.status === "closed"` in addition to `treasurerArchived`.

## Validation

- Backend:
  - Add tests for `closeFee` state changes, payment retention, and the 409 responses for already closed, edit, restore, and review.
  - Add a test that `getClearanceFees` excludes a closed collection.
  - Add a test that a closed collection does not block creating a replacement collection for the same dues type and academic year.
  - Run `cd backend; npm test`.
- Frontend:
  - Run `cd frontend; npm run build`.
  - Run ESLint on `orgDashboard.jsx`, `treasurerDashboard.jsx`, `studentDashboard.jsx`, and `dueDateNotice.jsx`.
- Manual:
  1. Archive a collection, click Close, confirm. Card stays in the Archived tab, is grayed, and shows Closed.
  2. Confirm the Fee, Payment, Transaction, and StudentFeeArchive records still exist.
  3. Open the student dues list. Closed collection appears grayed with no Pay action.
  4. Confirm the closed collection is absent from the clearance list.
  5. Confirm closed fees cannot be restored, edited, reviewed, or paid through the API.
  6. Confirm a non-closed archived collection can still be restored.
  7. Confirm a replacement collection can be created for the same dues type and academic year.

## Risks and out of scope

- Closing is terminal. Reopening a closed collection is out of scope.
- Existing clients or scripts that call `DELETE /fees/:id` will receive 404 after the route is removed.
- Closed collections remain in reports and audit views.
- If reopening is needed later, add an explicit Reopen action with its own confirmation and audit fields.
