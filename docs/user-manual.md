# SOMIS User Manual

Marinduque State University  
Student Organization Management and Information System

---

## Table of Contents

1. [Introduction](#1-introduction)
2. [Accounts and Roles](#2-accounts-and-roles)
3. [Getting Started](#3-getting-started)
4. [Student Portal](#4-student-portal)
5. [Organization President](#5-organization-president)
6. [Secretary](#6-secretary)
7. [Treasurer](#7-treasurer)
8. [Public Information Officer (PIO)](#8-public-information-officer-pio)
9. [Faculty Adviser and Department Dean](#9-faculty-adviser-and-department-dean)
10. [SDO Director](#10-sdo-director)
11. [OVPSAS Administrator](#11-ovpsas-administrator)
12. [Approval Workflows](#12-approval-workflows)
13. [Academic Periods and Archived Data](#13-academic-periods-and-archived-data)
14. [Reports and Exports](#14-reports-and-exports)
15. [Data Rules and Formats](#15-data-rules-and-formats)
16. [Troubleshooting and FAQ](#16-troubleshooting-and-faq)
17. [Glossary](#17-glossary)

---

## 1. Introduction

SOMIS is the official system for managing student organization records at Marinduque State University. It covers:

- Student registration and membership verification
- Organization plans, meetings, and resolutions
- Events and attendance
- Dues collections and payment verification
- Annual clearance
- Accomplishment reports
- Financial reports and history

Each user sees a dashboard based on their role. Access to tabs and actions depends on that role and on the status of the records.

---

## 2. Accounts and Roles

| Role | System name | Scope | Main responsibility |
|---|---|---|---|
| Student | `student` | Own membership | View dues, pay, attend events, track clearance |
| Organization President | `org_admin` | One organization | Lead the organization, review plans and resolutions |
| Secretary | `secretary` | One organization | Records, plans, meetings, resolutions, events, reports |
| Treasurer | `treasurer` | One organization | Collections, disbursements, payments, financial reports |
| Public Information Officer | `pio` | One organization | Announcements and communications |
| Faculty Adviser | `adviser` | One organization | Verify students, approve plans, dues, and resolutions |
| Department Dean | `dean` | One college | Review plans and resolutions |
| SDO Director | `director` | All organizations | Review and forward plans, resolutions, reports |
| OVPSAS Administrator | `admin` | System-wide | Manage colleges, organizations, directors, academic period |

### Access summary

| Capability | Student | President | Secretary | Treasurer | PIO | Adviser | Dean | Director | OVPSAS |
|---|---|---|---|---|---|---|---|---|---|
| Register account | Yes | Invited | Invited | Invited | Invited | Invited | Invited | Created | Created |
| View own dues | Yes | Yes | Yes | Yes | Yes | No | No | No | No |
| Manage roster | No | Class only | No | No | No | Yes | No | No | No |
| Create Organization Plan | No | Yes | Yes | No | No | No | No | No | No |
| Review Organization Plan | No | Yes | No | No | No | Yes | Yes | Yes | Yes |
| Create meetings | No | Yes | No | No | No | No | No | No | No |
| Create resolutions | No | No | Yes | No | No | No | No | No | No |
| Review resolutions | No | Yes | No | No | No | Yes | Yes | Yes | Yes |
| Create events | No | No | Yes | No | No | No | No | No | No |
| Record expenses | No | No | No | Yes | No | No | No | No | No |
| Verify payments | No | No | No | Yes | No | No | No | No | No |
| Generate reports | No | No | No | Yes | No | No | No | No | No |
| Generate Accomplishment Report | No | No | Yes | No | No | No | No | No | No |
| Verify student membership | No | No | No | No | No | Yes | No | No | No |
| Set academic period | No | No | No | No | No | No | No | No | Yes |

---

## 3. Getting Started

### 3.1 Registration requirements

Students register through the Student Registration form.

| Email type | Example | Verification documents | Initial status |
|---|---|---|---|
| Institutional | `name@marsu.edu.ph`, `name@marstateu.edu.ph` | Not required | Verified |
| Non-institutional | `name@gmail.com`, other approved domains | **Valid ID and COR required** | Pending adviser verification |

Only these domains are accepted:

- `@marsu.edu.ph`
- `@marstateu.edu.ph`
- `@gmail.com`

### 3.2 Registration form fields

| Field | Required | Notes |
|---|---|---|
| College | Yes | From the OVPSAS college list |
| Organization | Yes | Must belong to the selected college |
| Program | Yes | From the selected college's programs |
| Year level | Yes | 1st to 5th Year+ |
| Section | Yes | Format `BSIT-1A` (program-year+letter) |
| First name, Last name | Yes | |
| Middle initial, Suffix | No | |
| Student ID number | Yes | Exactly **7 characters**, e.g., `22B2611` |
| Contact number | Yes | Exactly 11 digits |
| Birth date | Yes | |
| Official email | Yes | Institutional or approved Gmail |
| Valid ID | Non-institutional only | JPG, PNG, WEBP, or PDF, max 5 MB |
| COR | Non-institutional only | JPG, PNG, WEBP, or PDF, max 5 MB |

### 3.3 ID and COR upload guidance

- **Valid ID:** upload the front of the ID with the name, year level, section, and ID number clearly visible.
- **COR:** upload the Certificate of Registration with the name, program, year level, section, and student ID number clearly visible.

### 3.4 Account setup

1. After registering, the student receives one email containing the confirmation and the setup link.
2. Open the email and click **Set Up Account Password**.
3. Create a password and sign in.
4. The link expires after 24 hours.

For non-institutional emails, the same email explains that membership is pending adviser verification.

### 3.5 Logging in

1. Open the SOMIS login page.
2. Enter the email and password.
3. The system opens the dashboard for the account role.

---

## 4. Student Portal

### 4.1 Tabs

| Tab | Purpose |
|---|---|
| Overview | Summary of memberships, events, fees, clearance status |
| My Organization | Organization profile and officers |
| Events & Activities | Events, joining, attendance |
| Meetings | Meetings and RSVP |
| Organization Fees | Dues, payment submission |
| Digital Clearance | Annual clearance requirements |
| Account | Profile, avatar, academic details |

### 4.2 Membership verification

| Status | What the student sees | Access |
|---|---|---|
| Verified | Normal dashboard | All tabs |
| Pending | Modal: "Pending adviser verification" | Overview and My Organization only |
| Rejected | Modal with adviser remarks and resubmit form | Overview and My Organization only |

- Pending and rejected students are **not included in dues targeting**.
- To resubmit, upload a new valid ID and COR. The status returns to Pending.
- After approval, the dashboard updates automatically without a page refresh.

### 4.3 Paying dues

1. Open **Organization Fees**.
2. Select an active collection.
3. Choose GCash.
4. Enter the **13-digit GCash reference number** from the receipt.
5. Upload the receipt image.
6. Submit the payment.
7. Wait for the treasurer to verify it.

| Payment status | Meaning |
|---|---|
| Pending manual review | Waiting for treasurer verification |
| Verified | Payment accepted |
| Rejected | Payment rejected; review the reason |

### 4.4 Clearance

- Clearance is annual.
- It is derived from collections flagged **Requires clearance**.
- The card shows **Not yet available**, **X pending**, **Cleared**, or **Unavailable**.
- Click the card to open Digital Clearance.
- Requirements are satisfied when the related collection is paid and verified.
- The clearance PDF can only be downloaded once every requirement is completed. Until then, the download button stays disabled and the screen shows the pending requirements.

### 4.5 History

- The Fees and Clearance tabs have an **Academic period** selector.
- Closed and archived periods are read-only.
- The selector only shows periods from **AY 2026-2027** onward.

---

## 5. Organization President

### 5.1 Tabs

| Tab | Purpose |
|---|---|
| Overview | Organization summary and standing |
| Members | Organization Officers and Regular Members |
| Resolutions | Review resolutions from the secretary |
| Dues | Collection records |
| Manage Classes | For parent organizations with class organizations |
| Meetings | Create and manage meetings |
| Organization Plan | Review the plan submitted by the secretary |
| Annual Clearance | Organization clearance checklist |

### 5.2 Reviewing the Organization Plan

1. Open **Organization Plan**.
2. Open the pending submission.
3. Review the vision, mission, backgrounder, projects, and budgets.
4. Click **Approve** or **Reject**.
5. Rejections require remarks.

The plan moves to the adviser after the president approves it.

### 5.3 Meetings

1. Open **Meetings**.
2. Create a meeting.
3. Select the **Program / Service** from the approved plan.
4. Set the title, date, time, venue, and audience.
5. Submit.

| Field | Notes |
|---|---|
| Venue | Dropdown with standard venues and **Others** for a custom venue |
| Audience | All Members, Officers, or Students |
| Target year/section | Optional narrowing |

After the meeting:
- Members can join.
- The president records final attendance.
- The meeting can be ended early.
- A meeting must be held (or ended) before a resolution can reference it.

### 5.4 Resolutions

- The president reviews resolutions after the secretary submits them.
- Approval forwards the resolution to the adviser.
- Rejection requires remarks and returns it to the secretary.

---

## 6. Secretary

### 6.1 Tabs

| Tab | Purpose |
|---|---|
| Overview | Members, resolutions, attendance rate |
| Resolutions | Create, submit, and track resolutions |
| Organization Plan | Create the annual plan |
| Accomplishment Report | Generate the semester report |
| Events | Create events from adopted resolutions |
| Attendance Fines | Manage event attendance fines |
| Meetings | View meetings |
| Executive Roster | Officers and members |

### 6.2 Creating the Organization Plan

1. Open **Organization Plan**.
2. Click **New Organization Plan**.
3. Fill in the vision, mission, and backgrounder.
4. Add at least one project.
5. For each project, provide:
   - Program / Service
   - Project description
   - Objectives
   - Activities / strategies
   - Target groups
   - Time frame
   - Budget items
   - Success indicators
   - Responsible persons
6. Attach supporting documents if needed.
7. Click **Save draft** to keep an unfinished plan.
8. The form also autosaves 2 seconds after the last edit.
9. Click **Submit for review** when the plan is complete.

Drafts are visible only to the officer who created them. Open **Organization Plan** and click **Continue** on the draft card to resume. A draft does not unlock meetings or resolutions until it is submitted and approved.

The plan is valid for one academic year. It follows this chain:

```
Secretary -> President -> Adviser -> Dean -> Director -> OVPSAS
```

Meetings and resolutions cannot be created until the plan is approved.

### 6.3 Creating a meeting

Meetings are created by the president, not the secretary. The secretary can view meetings in the Meetings tab.

### 6.4 Creating a resolution

1. Open **Resolutions**.
2. Click to create a new resolution.
3. Select a meeting that has already been held.
4. Fill in the resolution title and subject.
5. Complete the activity proposal:
   - Proposal title
   - Activity category
   - Objectives and description
   - Requested dates
   - Venue
   - Expected attendees
   - Target audience
   - Budget and fund sources
   - Project lead and contact
6. Attach the resolution document if needed. Both resolution and proposal attachments are optional.
7. Save as draft, then submit.

For resolutions with a dues collection, the form suggests a per-student amount based on the approved plan budget and the eligible target students. The suggestion is editable; the amount you enter is the one saved.

Target audience options include **All members**, program groups such as **BSIT** or **BSIS**, and **All Org Officers**. All Org Officers targets only the officer roster.

Resolution chain:

```
Secretary -> President -> Adviser -> Dean -> Director -> OVPSAS -> Adopted
```

Only **Adopted** resolutions can produce events or fund dues collections.

### 6.5 Creating an event

1. Open **Events**.
2. Create an event from an adopted resolution.
3. The event inherits the title, dates, venue, category, and audience from the resolution.
4. Attendance days are generated from the event dates.

Event attendance:
- Generate QR codes per attendance checkpoint.
- Students scan the QR code.
- The secretary can also record manual attendance.
- Attendance fines can be configured.

### 6.6 Attendance fines

| Status | Meaning |
|---|---|
| Unpaid | Fine is outstanding |
| Paid | Payment verified |
| Waived | Excused by the secretary |

### 6.7 Accomplishment Report

1. Open **Accomplishment Report**.
2. Click **Generate report**.
3. Select the academic period.
4. Click **Generate draft**.

The report is built from the approved plan, activities, meetings, resolutions, and financial records.

Sections:

| Section | Content |
|---|---|
| Cover | Letterhead, title, AY, submitted by president, submitted to OVPSAS |
| Officer roster | Officers only, photos from member profiles |
| Introduction | Generated summary |
| Highlights | Generated outcomes |
| Programs and Services | Per plan project |
| Activities Conducted | Per event |
| Photo Documentation | Proof photos per activity |
| Meetings Conducted | Per meeting |
| Resolutions Passed | Per adopted resolution |
| Financial Highlights | Collections, disbursements, utilization |
| Challenges and Recommendations | Editable |
| Conclusion | Generated |
| Signatories | Secretary, President, Adviser |

Editing rules:
- All generated paragraphs can be edited.
- Proof photos: maximum 5 per activity or project, with optional captions.
- Roster photos come from member profiles but can be replaced for the report only.
- The report can be downloaded as PDF or printed.

Submission chain:

```
Secretary -> Adviser -> Director -> OVPSAS
```

### 6.8 Attendance rate card

The card shows the average turnout for the active period:

- Events: present participants divided by expected attendees.
- Meetings: present members divided by invited members.
- Shows **N/A** when there is no attendance data.

---

## 7. Treasurer

### 7.1 Tabs

| Tab | Purpose |
|---|---|
| Overview | Collections, expenses, available funds |
| Financial Ledger | Disbursement records |
| Dues Collection | Collections and balances |
| Payment Verification | Verify student payments |
| Reports | Generate financial reports |
| Budgets | Approved plan budget |
| Meetings | View meetings |
| Organization Plan | View the approved plan |

### 7.2 Financial Ledger

1. Open **Financial Ledger**.
2. Use the academic period selector to switch periods.
3. Click **Record Expense**.

Required fields:

| Field | Notes |
|---|---|
| Particulars | Short description |
| Category | Expense category |
| Amount | Numeric |
| OR No. / Reference | Required |
| Funding source | Dues collection or borrowed funds |
| Receipt image | Required |
| Transaction date | Automatic; not editable |

Rules:
- Expenses are saved as Pending until reviewed.
- Closed and archived periods are read-only; the Record Expense button is disabled.

### 7.3 Dues collections

Collections can come from an adopted resolution or from a direct/standalone dues type created by the organization leader.

| Field | Resolution collection | Direct collection |
|---|---|---|
| Title | Resolution dues plan | Dues type or override |
| Category | Resolution dues plan | Dues type or override |
| Amount | Resolution dues plan | Dues type default or override |
| Target audience | Resolution audience | Dues type default or override |
| Due date | Treasurer | Treasurer |
| Requires clearance | Treasurer | Dues type default or override |

Direct dues types are org-wide and valid for the whole year, not per semester. Manage them in **Dues Collection > Manage Dues Types**. A dues type can be added, archived, or restored. It cannot be edited after it is created, and it cannot be deleted; archive it instead. A confirmation warns about this when saving, and also notes that a collection cannot be edited once the adviser approves it. Amounts are shown with comma separators and two decimals. The default target audience choices are All members, BSIT, BSIS, and All Org Officers. A dues type can fund only one direct collection per academic year; types already used this year appear disabled in the collection form to avoid duplicates. The adviser must approve a collection before students can pay.

For a resolution-based collection, the target audience follows the adopted resolution and stays read-only. A collection-only resolution targets all members for its dues year.

### 7.4 Payment verification

1. Open **Payment Verification**.
2. Select the academic period.
3. Filter by Pending or Verified.
4. Review the student, reference number, amount, and receipt.
5. Click **Verify** or **Reject**.

Rules:
- Rejection requires a reason.
- Closed and archived periods are read-only.
- Only verified payments count toward collection totals and clearance.

### 7.5 Budgets

- The budget comes from the approved Organization Plan.
- Shows total budget, disbursements, remaining, and utilization.
- Per-project utilization is not yet computed because expenses are not tagged to plan projects.

### 7.6 Reports

| Report | Content |
|---|---|
| Financial Summary | Collections and disbursements totals, available balance, borrowings |
| Dues Master List | Member-level dues status |
| Liquidation Report | Collections received and disbursements per collection |
| Budget Allocation Report | Approved plan budget and usage |
| Financial Ledger | Row-level disbursements |

Output options:

- **Download PDF**
- **Export CSV**
- **Print**

Rules:
- Academic period selector controls the data.
- Closed and archived periods can be viewed and exported.
- New transactions can only be recorded in the current period.

---

## 8. Public Information Officer (PIO)

### 8.1 Tabs

| Tab | Purpose |
|---|---|
| Overview | Published, scheduled, draft, and archived announcements |
| Announcements | Create and manage announcements |
| Meetings | View meetings |

Announcement statuses:

| Status | Meaning |
|---|---|
| Draft | Not yet published |
| Scheduled | Will publish at a set time |
| Published | Visible to members |
| Archived | Removed from active view |

---

## 9. Faculty Adviser and Department Dean

### 9.1 Tabs

| Tab | Purpose |
|---|---|
| Overview | Pending resolutions and forwarded items |
| Resolution Review | Approve or reject resolutions |
| Manage Organization | Roster, officers, and assignments |
| Student Verification | Verify non-institutional student registrations |
| Dues Approval | Approve or reject collections |
| Expense Approval | Approve or reject disbursements |
| Meetings | View meetings |
| Accomplishment Report | Review submitted reports |
| Organization Plan | Review submitted plans |

### 9.2 Adding officers

1. Open **Manage Organization**.
2. Click to add an officer.
3. Search for a registered student or enter the details.
4. Select the position.

Rules:
- Roles already assigned are grayed out and cannot be selected.
- Multi-slot positions: Business Manager, Sgt. at Arms.
- Single-slot positions: President, Vice-President, Secretary, Treasurer, Auditor, P.I.O, Muse, Escort, Adviser, Dean.
- If the person already has a Member record, the system promotes that record instead of creating a duplicate.
- ID number must be exactly 7 characters.

### 9.3 Student verification

The tab shows counts per status:

```
Pending (n) | Rejected (n) | Verified (n)
```

1. Open a pending student.
2. View the uploaded ID and COR.
3. Click **Approve** or **Reject**.
4. Rejections require a reason.

Rejection reasons:

- Incomplete requirements
- Wrong document
- Unclear file
- Needs signature
- Others (with remarks)

Rules:
- Approved students join dues and events.
- Rejected students can resubmit.
- Institutional accounts are verified automatically and do not appear here.
- The registrar bulk upload is under maintenance.

### 9.4 Approving dues and expenses

- Dues collections require adviser approval before students can pay.
- Expenses require adviser approval before they count in the ledger.
- Rejections require remarks.

---

## 10. SDO Director

### 10.1 Tabs

| Tab | Purpose |
|---|---|
| Overview | Pending and forwarded resolutions |
| Resolution Review | Review resolutions from the dean |
| Documents | Review organization plans and accomplishment reports |

### 10.2 Review chains

```
Plan:    President -> Adviser -> Dean -> Director -> OVPSAS
Report:  Adviser -> Director -> OVPSAS
Resolution: President -> Adviser -> Dean -> Director -> OVPSAS
```

Approval forwards the record to the next reviewer. Rejection returns it to the submitter with remarks.

---

## 11. OVPSAS Administrator

### 11.1 Tabs

| Tab | Purpose |
|---|---|
| Overview | Recognized organizations, advisers, resolutions |
| Organizations | Create and manage organizations |
| Colleges | Manage colleges and programs |
| Accomplishment Reports | Review reports |
| Organization Plans | Review plans |
| Resolutions | Review resolutions |
| Directors | Manage director accounts |
| Academic Period | Set the active academic year and semester |

### 11.2 Academic period

The active period controls what every dashboard treats as current.

| Label | Meaning |
|---|---|
| Active | The saved active academic period |
| Calendar | The period derived from today's date, if different |
| Current | Same as the backend active period |
| Archived | An earlier period; read-only |
| Upcoming | A later period; grayed and not selectable |

Rules:
- The baseline is **AY 2026-2027**.
- The dropdown generates the baseline up to the current year plus one future year.
- Changing the active period updates all dashboards in real time.
- Changing the period does not delete or archive data. Previous records stay viewable through the period selector.

---

## 12. Approval Workflows

### 12.1 Document chains

| Document | Chain |
|---|---|
| Organization Plan | President -> Adviser -> Dean -> Director -> OVPSAS |
| Accomplishment Report | Adviser -> Director -> OVPSAS |

### 12.2 Resolution chain

| Step | Reviewer | Status after approval |
|---|---|---|
| 1 | President | Pending Adviser Review |
| 2 | Adviser | Pending Dean Review |
| 3 | Dean | Pending Director Review |
| 4 | Director | Pending OVPSAS Approval |
| 5 | OVPSAS | Adopted |

### 12.3 Status tables

**Organization document statuses**

| Status | Meaning |
|---|---|
| Draft | Saved but not yet submitted; visible to the creator only |
| Pending President Review | Waiting for the president |
| Pending Adviser Review | Waiting for the adviser |
| Pending Dean Review | Waiting for the dean |
| Pending Director Review | Waiting for the director |
| Pending OVPSAS Review | Waiting for final approval |
| Approved | Fully approved |
| Rejected | Returned for revision |

**Fee statuses**

| Status | Meaning |
|---|---|
| Active | Open for payment |
| Archived | Due date passed or manually archived |
| Pending adviser | Waiting for adviser approval |
| Approved | Visible to students |

---

## 13. Academic Periods and Archived Data

### 13.1 Period labels

| Label | Meaning | Selectable | Write access |
|---|---|---|---|
| Current | Active semester | Yes | Yes |
| Closed | Earlier semester in the current academic year | Yes | No, viewing only |
| Archived | Past academic year | Yes | No, viewing only |
| Upcoming | Later semester or future academic year | No, grayed | No |

### 13.2 Closed and archived behavior

Closed and archived periods allow:

- Viewing records
- Searching and filtering
- Downloading PDF and CSV
- Printing

Closed and archived periods do not allow:

- Creating records
- Editing records
- Approving or rejecting
- Recording payments
- Verifying payments

### 13.3 Data retention

- Changing the academic period does not delete data.
- Fee collections, transactions, documents, and other records stay in the database.
- Records without a period tag are matched using their dates.

---

## 14. Reports and Exports

### 14.1 Treasurer reports

See [7.6 Reports](#76-reports).

### 14.2 Accomplishment report PDF

- Paper size: Folio, 8.5 x 13 inches.
- Header and footer on every page.
- Page numbers.
- Burgundy accents and readable typography.

### 14.3 Clearance PDF

- Paper size: A4.
- 300 DPI.
- Two copies: student copy and organization copy.
- Download is available only when the student is cleared. Incomplete clearances show a progress preview but cannot be downloaded.

### 14.4 CSV export

- UTF-8 with BOM for Excel.
- Two-decimal numbers.
- No currency symbols.

---

## 15. Data Rules and Formats

| Data | Rule |
|---|---|
| Section | `PROGRAM-YEARLETTER`, e.g., `BSIT-1A` |
| Student ID number | Exactly 7 characters, e.g., `22B2611` |
| Contact number | Exactly 11 digits |
| GCash reference | Exactly 13 digits |
| Money | Comma separators, two decimals |
| Academic year | `YYYY-YYYY`, consecutive years |
| Email | Institutional or approved Gmail |

### 15.1 Section examples

| Input | Stored |
|---|---|
| `bsit 1a` | `BSIT-1A` |
| `BSIT 3-B` | `BSIT-3B` |
| `3C` with BSIS and 3rd Year | `BSIS-3C` |
| `A` with BSIT and 1st Year | `BSIT-1A` |

---

## 16. Troubleshooting and FAQ

### I did not receive the setup email.

- Check the spam folder.
- Confirm the email address.
- Ask the OVPSAS administrator to resend the setup link.

### My membership is still pending.

- Non-institutional registrations require adviser verification.
- Open the dashboard to see the submitted date.
- Contact the faculty adviser.

### My verification was rejected. What do I do?

1. Open the dashboard.
2. Read the adviser remarks.
3. Upload a new valid ID and COR.
4. Submit for review again.

### Why can I not open Events, Meetings, Fees, Clearance, or Account?

Those tabs are locked while membership verification is pending. Only Overview and My Organization are available.

### Why is a closed or past academic period read-only?

Closed semesters and archived academic years are for viewing and reporting only. Switch to the current period to create or edit records.

### Why is a future academic period grayed out?

Future periods are labeled Upcoming and cannot be selected until they become current.

### Why can I not find a collection or member in the dropdown?

- Collections must be approved by the adviser.
- Positions already assigned are grayed out.
- Members without the required academic details may not appear in some lists.

### Why is the attendance rate N/A?

There is no attendance data for the active period yet. The rate appears after events or meetings have attendance records.

### Why does the accomplishment report show no activities?

Activities come from events. Create events from adopted resolutions first.

### Why does the accomplishment report show no programs?

Programs come from the approved Organization Plan. Approve the plan first.

---

## 17. Glossary

| Term | Meaning |
|---|---|
| AY | Academic Year |
| COR | Certificate of Registration |
| OR | Official Receipt |
| OVPSAS | Office of the Vice President for Student Affairs and Services |
| SDO | Student Development Office |
| CICSSO | College of Information and Computing Sciences Student Organization |
| Plan | Organization Plan for the academic year |
| Resolution | Formal decision adopted through the review chain |
| Adopted | Final approved status of a resolution |
| Clearance | Annual requirement completion record |
| Closed semester | An earlier semester in the current academic year, read-only |
| Archived period | A previous academic year, read-only |
| Upcoming period | A future academic period, not yet selectable |
| Turnout | Attendance rate for an event or meeting |

---

## Related documents

| Document | Purpose |
|---|---|
| [Data Flow Diagram](dfd.md) | Level 0 to 3 process, data store, and data flow tables |
| [Data Flow Diagram in Word](SOMIS-DFD.docx) | Formatted Word version with diagram-ready tables |

---

*End of manual.*
