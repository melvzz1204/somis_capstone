# Student Account: organization-only program dropdown

## Context

The student Account tab currently builds the Program / Course options from the distinct `program` values in the organization roster for parent organizations. CICSSO (`6ab76d6b4749cf56183be802`) is a parent organization under the College of Information and Computing Sciences, and the public `GET /api/v1/colleges` response shows that CICS has exactly 3 catalog programs:

- BS Information Technology
- BS Computer Science
- BS Information Systems

The roster has more distinct program strings, so the dropdown shows 5 entries. The extra values are roster `memberorganizations.program` values, not college catalog entries.

Decision: for parent and suborganizations, the organization's college catalog is the authoritative program list. Roster variants must not appear in the student Account dropdown.

## Implementation tasks

1. `frontend/src/component/organization-main/studentDashboard.jsx` (`AccountPanel`)
   - Keep the existing `organization` and `programOptions` props.
   - Resolve the source list in this priority order:
     1. **Class organization** with `organization.program`: use only that program.
     2. **Parent or suborganization** whose `organization.college` matches a college by `code` or `name` (case-insensitive): use that college's `programs[].name` values.
     3. **Fallback** when no college matches: use the distinct roster `programOptions`.
     4. **Final fallback**: use only the student's current `form.program` and render the text input.
   - Add the student's current program only when it is not already in the source list (compare case-insensitively and trimmed).
   - Deduplicate the source list case-insensitively.
   - Keep `useProgramSelect` true when the source has more than one option, a class program exists, or a matching college exists. Otherwise render the existing text input.
   - Update the helper text:
     - Class: "Program for this class organization."
     - College catalog: "Programs offered by your organization's college."
     - Roster fallback: "Programs currently in your organization."
     - No source: "Type your program."
   - Leave section prefixing, section suggestions, avatar, lock behavior, and save payload unchanged.

2. Parent dashboard (`StudentDashboard`)
   - Keep `accountProgramOptions` derived from the roster as the fallback source only.
   - Continue passing `organization` and `programOptions` to `AccountPanel`.

3. Backend
   - No change. `updateStudentAccount` already syncs `profile.college` from the selected catalog program.

## Expected result

- CICSSO Account tab shows exactly **BS Information Technology**, **BS Computer Science**, and **BS Information Systems**.
- A student whose current program is a legacy value not in the catalog sees that one extra current option so their saved data is not lost.
- Class organizations show only their class program.
- Organizations whose college is not in the catalog fall back to roster programs, then to a text input.

## Validation

- Run `cd frontend; npm run build`.
- Run ESLint on `studentDashboard.jsx`; only the existing unrelated `useEffect` warning is expected.
- Manual checks:
  1. Open a CICSSO student Account tab and count the Program options. Expected: 3, or 3 plus one legacy current value.
  2. Open a class organization student and confirm only the class program appears.
  3. Test an organization with a college not present in `colleges` and confirm the roster fallback still works.
  4. Save a program and confirm the profile and roster update as before.

## Risks and out of scope

- Matching relies on `organization.college` containing the college name or code. Unknown values fall back to roster programs.
- Roster program values may still be inconsistent in member lists; cleaning that data is out of scope.
- Adding an explicit `organization.programs` list is out of scope. The college catalog is the chosen source.
