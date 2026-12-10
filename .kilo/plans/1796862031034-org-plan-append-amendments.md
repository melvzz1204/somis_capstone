# Organization Plan: add projects after approval (append-only)

## Goal

Once an Organization Plan is **Approved**, the secretary/president can add new projects only. Nothing that was already approved may be edited or removed. The added project(s) go through the same review chain on the **same plan card**, with a visible tag such as “New project added — kindly review.” If the addition is rejected, only the newly added batch is rejected; the previously approved projects remain approved and in effect.

## Confirmed decisions

1. **Same plan card / same document** — no separate amendment submission.
2. **Add-only** — title, vision, mission, backgrounder, and all approved projects are permanently locked.
3. **Normal review chain** — the plan card moves to `Pending … Review` with a tag marking the new batch. Do not use “amendment” wording in the UI.
4. **Previous version stays active** — while the addition is pending or rejected, meetings, resolutions, and accomplishment reports keep using the last approved version.
5. **One decision per batch** — all projects added in one submission are approved or rejected together.
6. **Reject only the addition** — the card shows “New project rejected” and states that previously approved projects remain approved. The batch can be revised/resubmitted or discarded.
7. **Edits restart review** — changing a batch already under review resets the chain to its first reviewer.
8. **Reuse the plan modal** in append mode; approved projects display read-only with a lock badge.
9. Only the current academic year is addable; archived periods remain read-only.

## Current behavior (reference)

- Plan is fully locked once `status === "Approved"`: `backend/src/controllers/organizationDocumentController.js:1183` (`OPEN_STATUSES` at line 118).
- UI hides Edit/New Plan for approved plans: `frontend/src/component/organization-main/organizationDocumentWorkspace.jsx:627` and `:509`.
- Only `Approved` plans are returned to meetings/resolutions/reports: `organizationDocumentController.js:1549`.
- Project IDs are used by plan links: `backend/src/util/planLink.js:46-59`.
- Plan model: `backend/src/models/OrganizationDocument.js` (`planProjectSchema` line 183, `planSchema` line 207).

## Data model changes

`backend/src/models/OrganizationDocument.js`

- `planProjectSchema` add:
  - `addedAfterApproval: { type: Boolean, default: false }`
  - `addedAt: Date`
  - `addedBy: { type: ObjectId, ref: "User" }`
  - `approvalStatus: { type: String, enum: ["Approved", "Pending", "Rejected"], default: "Approved" }`
    - Locked projects stay `Approved`.
    - A newly added batch starts `Pending`, becomes `Rejected` if the batch is rejected, and `Approved` after final approval.
- Add `approvedSnapshotSchema` (`_id: false`): `title`, `plan: planSchema`, `totalBudget`, `approvedAt`, `approvedBy`, and the five review subdocuments (`presidentReview` … `ovpsasReview`).
- Document fields:
  - `projectsLockedAt: Date` — set on first final approval.
  - `lockedProjectCount: { type: Number, default: 0, min: 0 }` — number of leading projects that are approved and locked.
  - `approvedSnapshot: { type: approvedSnapshotSchema, default: undefined }` — the last approved version while a new batch is in review/rejected.

Backward compatibility: existing approved documents have no lock fields. Treat `status === "Approved"` as locked and lazily initialize `projectsLockedAt`/`lockedProjectCount` on the first addition. No migration script required.

## Backend changes

`backend/src/controllers/organizationDocumentController.js`

### 1. Helpers

- `snapshotApprovedVersion(document)` → plain object copied from the approved version (`document.plan.toObject()`, totals, reviews, `approvedAt`, `approvedBy`).
- `buildAddedProjects({ existingProjects, submittedProjects, lockedCount, user })` → `{ error }` or `{ projects }`:
  - Reject when `submittedProjects.length <= lockedCount` ("Add at least one new project").
  - For indexes `< lockedCount`, compare canonical content (reuse `normalizePlanProject`) with the existing project. Any difference or deletion → 409 "Approved projects cannot be edited or removed."
  - Preserve existing `_id` and metadata for locked projects.
  - For indexes `>= lockedCount`, allow edit/remove. If a submitted `_id` matches an existing not-yet-approved project, preserve it; otherwise treat it as new and stamp `addedAfterApproval = true`, `addedAt = now`, `addedBy = req.user._id`, `approvalStatus = "Pending"`.
  - Accept a `batchStatus` argument so the same helper can mark the batch `"Pending"` on save/resubmit or `"Rejected"` on rejection.
- `shapeApprovedSnapshot(document)` → object shaped like an approved plan document:
  `{ _id, title, documentType, schoolYear, plan, totalBudget, approvedAt, approvedBy, status: "Approved", isPreviousApprovedVersion: true }`.
- `restoreApprovedSnapshot(document)` → used by the discard action: replace `plan`, `totalBudget`, review fields, `approvedAt`, `approvedBy` from the snapshot; clear `approvedSnapshot`; set `status = "Approved"`.

Keep `normalizePlanProject` content-only; pass IDs through `buildAddedProjects`.

### 2. `updateOrganizationDocument` (line 1142)

- Compute `isLockedPlan = Boolean(document.projectsLockedAt) || (document.documentType === "Activity Plan" && document.status === "Approved")`.
- Locked plans accept `action` values:
  - `"add-projects"` — add/edit/reject-revise the current batch.
  - `"discard"` — only when `status === "Rejected"` and `approvedSnapshot` exists; restore the snapshot and return the card to `Approved`.
- If status is `Approved`:
  - Save `approvedSnapshot = snapshotApprovedVersion(document)` **before** changing the plan.
  - Set `projectsLockedAt = document.approvedAt || new Date()` and `lockedProjectCount = document.plan.projects.length`.
- Enforce plan-level fields: submitted `title`, `vision`, `mission`, `backgrounder` must equal the stored values (trimmed); otherwise 409.
- Run `buildAddedProjects` on `validation.data.plan.projects` with `batchStatus = "Pending"`; replace the projects array.
- Reset review state on **every** locked-plan add/lock save:
  - `status = getInitialStatus("Activity Plan", req.user.role)`
  - clear the five review fields, `approvedAt`, `approvedBy`
  - keep `approvedSnapshot` if it already exists (never overwrite it on later edits)
  - set `preparedBy = buildPreparedBy(req.user)`
- Keep attachments unchanged; do not delete files.
- Leave the existing non-locked update path untouched.

### 3. `reviewOrganizationDocument` (line 1378)

Final approval (`status === "Approved"`):

- Set `approvalStatus = "Approved"` on every project in the added batch.
- `projectsLockedAt = projectsLockedAt || new Date()`
- `lockedProjectCount = document.plan.projects.length`
- `approvedSnapshot = undefined`

Rejection when `document.approvedSnapshot` exists (i.e., the plan was previously approved):

- Set `approvalStatus = "Rejected"` on every project from index `lockedProjectCount` onward.
- Keep `document.status = "Rejected"` and keep `approvedSnapshot`.
- Do not touch locked projects or their `approvalStatus`.

Rejection of a never-approved plan keeps the existing behavior.

### 4. `getApprovedOrganizationPlan` (line 1549)

- Keep the current `Approved` lookup first.
- If none, query the same org/document type/academic year where `approvedSnapshot` exists (pending or rejected addition), sorted by `approvedSnapshot.approvedAt` descending, and return `shapeApprovedSnapshot(document)`.
- This keeps `meetingController`, `resolutionController`, `planLink`, and the accomplishment draft working against the last approved version. New projects are not linkable until the addition is approved.

### 5. Guards

- `createOrganizationDocument` (line 959): block creating another plan for the academic year if any existing document has `projectsLockedAt`, even when its status is `Rejected`.
- `deleteOrganizationDocument` (line 1486): block deletion when `projectsLockedAt` or `approvedSnapshot` is set: 409 "An approved Organization Plan cannot be deleted. Add a project instead."
- `getOrganizationPlanStatus` (line 1925): no structural change; the fallback keeps `approved: true` and returns the previous plan during review/rejection.

## Frontend changes

### `frontend/src/component/organization-main/organizationDocumentWorkspace.jsx`

- `hasActivePlan` (line 179): also treat `item.projectsLockedAt` as active, even if status is `Rejected`.
- Add `canAddProject = isPlan && canManageActiveSubmissions && (item.status === "Approved" || item.projectsLockedAt)`.
- Locked documents:
  - `Approved`: show **Add project**; no Edit/Delete.
  - `Pending …`: show **Continue adding** (or **Review new project** for reviewers); no Edit/Delete.
  - `Rejected` with `approvedSnapshot`: show **Revise new project** and **Discard new project**; no Edit/Delete.
- Status presentation:
  - While pending with a batch: tag “New project added — kindly review.”
  - When rejected: show the status as “New project rejected” with the note “Previously approved projects remain approved and in effect.”
  - While pending/rejected, keep the underlying status values so the existing filters and reviewer queues continue to work.
- Keep the New Organization Plan button hidden because `hasActivePlan` remains true.
- `openEditModal` stays for pre-approval Draft/Pending/Rejected plans.

### `frontend/src/component/organization-main/organizationPlanModal.jsx`

- Determine append mode once from the incoming document:
  `isAppendMode = Boolean(existingDocument && (existingDocument.status === "Approved" || existingDocument.projectsLockedAt))`
  and `lockedProjectCount = existingDocument?.lockedProjectCount ?? existingDocument.plan.projects.length`.
- `initialForm`: in append mode, if all loaded projects are locked, append one `emptyProject()` so the officer can start typing.
- Header: “Add new project to approved plan” or “Continue adding projects”; subtitle explains approved projects are locked.
- Plan-level inputs (title, vision, mission, backgrounder): `readOnly`, muted styling; no auto-save/draft behavior.
- Project cards:
  - Index `< lockedProjectCount`: read-only card with an **Approved / Locked** badge; hide Edit/Remove/Done.
  - Index `>= lockedProjectCount`: editable form with a **New project — for review** badge (or **Rejected — revise or remove** when `approvalStatus === "Rejected"`) and remove button.
- Add `readOnly` support to `planListField.jsx` and `planBudgetEditor.jsx` (read-only inputs, hide add/remove/paste controls). Do not duplicate the editors.
- `validateForm`: in append mode skip plan-level validation and validate only editable projects; require at least one editable project.
- `buildPlanPayload`: in append mode submit `action = "add-projects"` to `PUT /organization-documents/:id`; button label “Submit new project for review”; hide “Save draft”, auto-save effects, and “Load sample plan”.
- `requestClose` must not attempt a draft save in append mode.

### `frontend/src/component/organization-main/organizationPlanDetails.jsx`

- Per-project badges driven by `approvalStatus` and `addedAfterApproval`:
  - `Approved` + `addedAfterApproval` → “Added after approval”.
  - `Pending` → “New project — pending review”.
  - `Rejected` → “New project rejected”.
  - Locked original projects → no tag (or a subtle “Approved” tag).
- This is what reviewers see so they can immediately spot the new batch.

## State transitions

| Starting state | Action | Result |
| --- | --- | --- |
| `Approved` | Secretary adds projects | `Pending President Review`; snapshot saved; old projects `Approved`/locked; new batch `Pending` |
| `Approved` | President adds projects (org_admin) | `Pending Adviser Review`; snapshot saved; old projects `Approved`/locked; new batch `Pending` |
| `Pending …` / `Rejected` (locked) | Submitter edits/removes/adds in the batch | Status resets to first stage; reviews cleared; batch `Pending`; snapshot kept |
| `Pending OVPSAS Review` | OVPSAS approves | `Approved`; batch `Approved`; snapshot cleared; `lockedProjectCount = projects.length` |
| Any stage during batch review | Reviewer rejects | `Rejected`; batch `Rejected`; snapshot kept; previous approved projects remain in effect |
| `Rejected` (batch) | Submitter discards batch | Restore snapshot; `Approved`; batch removed; previous approved state restored |

## Edge cases and failure modes

- **Deleting a rejected addition** must be impossible; otherwise the original approved plan disappears.
- **Creating a new plan** after a batch is rejected must stay blocked.
- **Project IDs**: locked project `_id`s must be preserved so existing meeting/resolution plan links and accomplishment groupings keep working.
- **Batch rejection**: all projects in the batch get `approvalStatus = "Rejected"`; earlier approved batches keep `Approved`.
- **Discard**: restores `plan`, totals, reviews, `approvedAt`, and `approvedBy` from the snapshot so the card exactly matches its prior approved state.
- **Concurrent saves**: last write wins today; optionally include `document.updatedAt` in the payload and reject stale saves with 409. Not required for the first cut.
- **Archived academic year**: `isReadOnlyPeriod` already hides/blocks the action; keep the backend guard by only allowing additions on the active school year.
- **No new project supplied** on submit: reject with 400 instead of silently resubmitting the same plan.
- **Plan-level edits** attempted by a stale client: reject with 409.

## Validation

- Backend: `cd backend; npm test` (add unit tests to `backend/test/organizationDocumentController.test.js` for `buildAddedProjects`: add allowed, locked edit rejected, locked deletion rejected, IDs/metadata preserved, new batch stamped `Pending`; add coverage for marking a batch `Rejected` and restoring a snapshot).
- Frontend: `cd frontend; npm run lint; npm run build`.
- Manual flow:
  1. Approve a plan, add a project. Confirm old projects and vision/mission/title are read-only, new project shows “New project — for review,” then submit.
  2. Confirm the card returns to Pending President/Adviser Review with the tag “New project added — kindly review,” and reviewers see the new project tagged.
  3. While pending, create a meeting/resolution and generate an accomplishment draft — confirm they still use the previous approved version.
  4. Add another project while pending — confirm review restarts at the first reviewer.
  5. Approve fully — confirm the batch becomes Approved, the new project is usable in meetings/resolutions, and the plan is locked again.
  6. Reject the batch — confirm the card shows “New project rejected,” previous projects remain approved, and the batch can be revised/resubmitted.
  7. Discard the rejected batch — confirm the card returns to its previous Approved state and the rejected projects are removed.

## Out of scope

- Additions for archived academic years.
- Changing or deleting previously approved projects under any role.
- Separate amendment documents or per-project reviewer decisions.
- New notification types; existing pending-count badges already surface the batch to reviewers.
