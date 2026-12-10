# Remove dashboard Refresh buttons in favor of realtime updates

## Goal

Remove the redundant manual Refresh buttons from dashboard headers and dashboard panels. Every affected list already subscribes to the websocket `data-updated` broadcast, so the buttons add clutter without adding functionality.

## Decision

Remove dashboard refresh controls. Keep automatic fallback behavior so a disconnected socket still recovers without a button.

## Scope

Remove these refresh buttons and their now-unused imports:

- `frontend/src/pages/adviserDashboard.jsx`: Refresh button above the dues list and above the expenses list.
- `frontend/src/pages/orgDashboard.jsx`: Refresh button in the dues header.
- `frontend/src/component/organization-main/organizationDocumentWorkspace.jsx`: Refresh button in the document header.
- `frontend/src/component/organization-main/adminResolutionWorkspace.jsx`: icon-only Refresh resolutions button.
- `frontend/src/component/organization-main/studentVerificationReview.jsx`: Refresh button in the verification header.
- `frontend/src/component/organization-main/resolutionList.jsx`: Refresh button and the `onRefresh` prop.
- `frontend/src/component/organization-main/secretaryDashboard.jsx`: stop passing `onRefresh` to `resolutionList`.
- `frontend/src/component/organization-main/attendanceFinesManager.jsx`: Refresh button.

Keep these controls:

- `accomplishmentReportModal.jsx` "Regenerate draft" button. It generates data and is not a refresh control.
- All realtime subscriptions, reconnect handlers, visibility handlers, and existing polling intervals.
- Any refresh action that recomputes data rather than only reloading a list.

## Implementation tasks

1. Remove the refresh button JSX from each file in scope. Keep the existing `load...` or `refresh...` functions because realtime and fallback polling still call them.
2. Remove `RefreshCw` from each file where it is no longer used. Keep `LoaderCircle` where it is still used.
3. In `resolutionList.jsx`, remove the `onRefresh` prop and the button block that renders when `onRefresh` is provided. Remove the `onRefresh={refreshResolutions}` prop from `secretaryDashboard.jsx`.
4. Preserve loading and error states. The load functions already set those states; removing the button must not remove the indicators.
5. Add a fallback refresh interval only where the list has no existing interval. Use `fallbackMs: 60_000` so it runs only while the socket is disconnected:
   - `organizationDocumentWorkspace.jsx`: `useRealtimeRefresh(["organization-documents"], refreshDocuments, { fallbackMs: 60_000 })`.
   - `adminResolutionWorkspace.jsx`: add `{ fallbackMs: 60_000 }`.
   - `studentVerificationReview.jsx`: add `{ fallbackMs: 60_000 }`.
   - `attendanceFinesManager.jsx`: add `{ fallbackMs: 60_000 }`.
   - `secretaryDashboard.jsx`: add `fallbackMs: 60_000` to the existing realtime options.
6. Do not add another interval to `adviserDashboard.jsx` or `orgDashboard.jsx`. They already refresh dues and expenses every 15 seconds while the relevant tab is open.
7. Check the header layout after removal so the remaining controls stay aligned and no empty gap remains.

## Out of scope

- Removing or changing the websocket implementation.
- Removing the "Regenerate draft" action.
- Removing the notification badges, filter tabs, or polling intervals.
- Adding a visible "Live" indicator.

## Validation

- Run `cd frontend; npm run build`.
- Run ESLint on all changed files.
- Two-session test: with two browsers, create, approve, archive, close, and pay dues, submit resolutions, update documents, and update student verification records. Confirm each dashboard updates without a Refresh button.
- Disconnect the websocket or go offline, keep the tab visible, and wait 60 seconds. Confirm the fallback refresh runs for the lists that have `fallbackMs`.
- Reconnect and confirm the `connect` handler refreshes the lists once.
- Confirm the adviser and president dues lists still refresh every 15 seconds while their tabs are open.
- Confirm no unused `RefreshCw` imports, no unused `onRefresh` prop, and no empty gaps in the headers.

## Risks

- If a realtime resource name is missing or misspelled, removing the button reduces manual recovery. The two-session test must cover every affected resource.
- A long disconnect with a hidden tab still relies on the visibility handler or fallback. Keep both.
- Do not remove the accomplishment report regenerate action; it performs generation, not a reload.
