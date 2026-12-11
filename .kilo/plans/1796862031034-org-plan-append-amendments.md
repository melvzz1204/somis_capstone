# Full system reset: keep only the OVPSAS account

## Goal

Reset the database to a clean slate.

Delete every account except the OVPSAS administrator, along with all student profiles, members, organizations, and transactional records.

## Confirmed scope

Delete:

- All users except the selected OVPSAS administrator.
- All student profiles.
- All members and roster rows.
- All organizations, including parent organizations, suborganizations, and class organizations.
- All transactional records, including organization documents, resolutions, meetings, fees, dues types, payments, transactions, borrowings, repayments, events, attendance, fines, announcements, proposals, and student fee archives.
- Every other non-whitelisted database collection.

Keep:

- The selected OVPSAS administrator account.
- Colleges and their programs.
- Academic period settings.
- The administrator's avatar file.
- Backups and logs.
- Database indexes and schema definitions.

All other roles are deleted: director, dean, adviser, organization president, secretary, treasurer, PIO, class president, class treasurer, and student.

## Safety rules

- Create a new script at `backend/scripts/resetSystemData.js`.
- Dry run by default. No deletion without `--confirm=RESET`.
- Refuse to run when `NODE_ENV=production` unless `--allow-production` is passed.
- Take a full JSON backup of every collection before deleting anything.
- Copy the entire uploads folder to the backup folder before recreating it.
- Abort if the backup fails.
- Abort if no OVPSAS admin account is found.
- If more than one `admin` user exists, require `--keep-email=<ovpsas email>`.
- Abort if `--keep-email` does not match an `admin` user.
- Print the database name, administrator identity, kept collections, delete counts, and backup path before asking for confirmation.

## Script behavior

1. Connect to MongoDB using `MONGO_URI`.

2. Find administrator candidates:

   ```js
   const admins = await User.find({ role: "admin" })
     .select("_id name email avatar organization status")
     .lean();
   ```

   - If `--keep-email` is provided, select that account case-insensitively.
   - Otherwise, require exactly one administrator.
   - If multiple administrators exist without `--keep-email`, abort and print their names and emails.

3. Enumerate every collection:

   ```js
   const collections = await db.listCollections().toArray();
   ```

4. Define the keep list:

   - `users`: keep only the selected administrator `_id` values.
   - `colleges`: keep all documents.
   - `academicperiodsettings`: keep all documents.
   - Every other collection: delete all documents.

5. Dry-run output:

   - Database name.
   - Selected administrator name, email, role, and ID.
   - Kept collections with document counts.
   - Collections to be emptied with document counts.
   - Total documents to delete.
   - Uploads folder size and planned backup path.
   - Explicit message: “Nothing was deleted.”

6. On `--confirm=RESET`:

   - Create `backend/backups/full-reset-<timestamp>/`.
   - Export every collection to `<collection>.json`.
   - Write `manifest.json` with:
     - Database name
     - Timestamp
     - Kept administrator email and ID
     - Kept and deleted collections
     - Document counts
   - Copy `backend/uploads` to `backups/full-reset-<timestamp>/uploads/`.
   - Delete every user except the selected administrator.
   - Delete every document in every non-whitelisted collection.
   - Clear `organization` on the kept administrator because all organizations are deleted.
   - Update `academicperiodsettings.updatedBy` to the kept administrator or `null`.
   - Preserve the administrator avatar:
     - If the avatar path exists in the uploads backup, copy it into the recreated `backend/uploads/avatars/` folder.
     - If the file is missing, set the avatar field to `null`.
   - Recreate the standard upload folders:
     - `avatars`
     - `organization-documents`
     - `proposals`
     - `receipts`
     - `resolutions`
     - `student-verification`
   - Print final counts and the backup path.

7. Add `--backup-only` so the backup can be tested without deleting anything.

8. Add `--keep-email=<email>` for selecting one administrator when multiple admin accounts exist.

9. Optional restore helper:

   - Add `backend/scripts/restoreFullBackup.js --path=backups/full-reset-<timestamp>`.
   - Restore each JSON file into its collection with `insertMany`.
   - Restore the uploads backup.
   - Use only when the reset must be rolled back.

## Validation

- Run the dry run and review every collection count.
- Run `--backup-only` and confirm the backup folder and manifest are complete.
- On a copy of the database, run the full reset.
- Confirm:
  - Exactly the OVPSAS administrator remains in `users`.
  - `colleges` and `academicperiodsettings` are unchanged.
  - `organizations`, `members`, `studentprofiles`, `fees`, `payments`, `transactions`, `resolutions`, `meetings`, `events`, `organizationdocuments`, and all other non-whitelisted collections are empty.
  - The OVPSAS account can log in.
  - The admin dashboard loads without an organization.
  - The administrator avatar still displays.
  - The standard upload folders exist.
  - A new organization and adviser setup link can be created.
- Confirm the backup can be restored.

## Risks

- The reset is irreversible without the backup.
- All organizations must be recreated manually after the reset.
- Advisers, directors, officers, and students must be recreated or re-registered.
- The administrator's password is preserved. If it is unknown, use the password reset flow.
- Deleting all organizations removes their dues types, documents, and financial history.
- Keep the backup folder outside version control.

## Out of scope

- Recreating the real organizations, advisers, and directors after the reset.
- Changing the college and program catalog.
- Changing the active academic period.
- Migrating data from another system.
