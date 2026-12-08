# SOMIS Data Flow Diagram (DFD)

Marinduque State University
Student Organization Management and Information System

This document lists the DFD elements in tables so they can be transferred to a diagram tool. Levels 0 to 3 are covered. Level 4 is not applicable because the system granularity stops at the API operation level.

A formatted Word version with the same tables is available at [SOMIS-DFD.docx](SOMIS-DFD.docx).

---

## Table of Contents

1. [Notation and Conventions](#1-notation-and-conventions)
2. [Level 0: Context Diagram](#2-level-0-context-diagram)
3. [Level 1: Major Processes](#3-level-1-major-processes)
4. [Data Store Dictionary](#4-data-store-dictionary)
5. [Level 1 Data Flow Register](#5-level-1-data-flow-register)
6. [Level 2: Process Decomposition](#6-level-2-process-decomposition)
7. [Level 3: Detailed Process Logic](#7-level-3-detailed-process-logic)
8. [CRUD Matrix](#8-crud-matrix)
9. [Data Element Definitions](#9-data-element-definitions)
10. [Drawing Guide](#10-drawing-guide)

---

## 1. Notation and Conventions

This document uses Gane and Sarson notation.

| Symbol | DFD element | Gane and Sarson symbol |
|---|---|---|
| `P0`, `P1` ... | Process | Rounded rectangle with two compartments: process ID in the top strip, verb-phrase process name below |
| `E1`, `E2` ... | External entity | Square-cornered rectangle with the entity name inside |
| `D1`, `D2` ... | Data store | Open-ended rectangle, closed on the left and open on the right: store ID in the left compartment, store name in the main area |
| `F...` | Data flow | Arrow with a noun label |

### 1.1 Gane and Sarson rules

| Element | Rule |
|---|---|
| Process | Draw a rounded rectangle with the process ID in the top strip and a verb-phrase name in the body. Number it as `P0` for context, `P1` to `P14` for Level 1, `P1.1` for Level 2, and `P1.1.1` for Level 3. Every process needs at least one input and one output. |
| External entity | Draw a square-cornered rectangle with a noun name. It may connect only to a process. |
| Data store | Draw an open-ended rectangle with `D1` in the left compartment and the store name in the main area. It may connect only to a process. |
| Data flow | Draw one arrow with a noun label. Every arrow must be named. |
| Connections | Allowed: entity to process, process to entity, store to process, process to store, and process to process. Disallowed: entity to store, store to entity, entity to entity, and store to store. |
| Diagram rules | Child inputs and outputs must match the parent process. Process, store, entity, and flow names must be unique within the same diagram. |

Numbering rules:

| Level | Format | Example |
|---|---|---|
| 0 | `P0` | SOMIS |
| 1 | `P1` to `P14` | Manage Resolutions |
| 2 | `parent.child` | `7.5` Review Resolution |
| 3 | `parent.child.step` | `7.5.3` Apply approval decision |

Reading the tables: **Input** is a data flow entering the process. **Output** is a data flow leaving the process. **Stores** are the data stores the process reads or writes. **Actor** is the external entity that triggers or receives the process output.

---

## 2. Level 0: Context Diagram

### 2.1 Process 0

| ID | Process | Description |
|---|---|---|
| P0 | SOMIS | Receives requests from all user roles, validates access, stores records, enforces approval workflows, and returns dashboards, documents, reports, and notifications. |

### 2.2 External entities

| ID | External entity | Role in SOMIS | Main interest |
|---|---|---|---|
| E1 | Student | Registered member | Dues, payments, clearance, events, meetings, announcements |
| E2 | Organization President | `org_admin` | Plan approval, meetings, dues setup, resolution review, roster |
| E3 | Secretary | `secretary` | Organization plan, resolutions, events, attendance, accomplishment report |
| E4 | Treasurer | `treasurer` | Collections, payment verification, ledger, borrowings, reports |
| E5 | Public Information Officer | `pio` | Announcements |
| E6 | Faculty Adviser | `adviser` | Student verification, plan, resolution, dues, expense approvals |
| E7 | Department Dean | `dean` | Plan and resolution review |
| E8 | SDO Director | `director` | Plan, resolution, and report review |
| E9 | OVPSAS Administrator | `admin` | Colleges, organizations, directors, academic period, final approval |
| E10 | Email Service | Resend or SMTP provider | Delivers setup, verification, and review emails |

### 2.3 Level 0 data flows

| ID | From | Data flow | To |
|---|---|---|---|
| F0-01 | E1 Student | Registration details | P0 |
| F0-02 | E1 Student | Valid ID and COR files | P0 |
| F0-03 | E1 Student | Login credentials | P0 |
| F0-04 | E1 Student | Dues payment, GCash reference, receipt | P0 |
| F0-05 | E1 Student | Event join and attendance QR scan | P0 |
| F0-06 | E1 Student | Meeting RSVP | P0 |
| F0-07 | E1 Student | Profile and account updates | P0 |
| F0-08 | E1 Student | Clearance inquiry | P0 |
| F0-09 | P0 | Verification status | E1 Student |
| F0-10 | P0 | Dashboard summary | E1 Student |
| F0-11 | P0 | Fee assessment and payment status | E1 Student |
| F0-12 | P0 | Clearance status | E1 Student |
| F0-13 | P0 | Announcements and schedules | E1 Student |
| F0-14 | E2 President | Plan decision | P0 |
| F0-15 | E2 President | Meeting details, attendance, end action | P0 |
| F0-16 | E2 President | Dues collection setup | P0 |
| F0-17 | E2 President | Resolution decision | P0 |
| F0-18 | P0 | Pending plans, resolutions, roster, standing | E2 President |
| F0-19 | E3 Secretary | Organization plan content | P0 |
| F0-20 | E3 Secretary | Resolution content | P0 |
| F0-21 | E3 Secretary | Event, attendance, and fine setup | P0 |
| F0-22 | E3 Secretary | Accomplishment report content | P0 |
| F0-23 | P0 | Plan status, resolution status, events, report draft | E3 Secretary |
| F0-24 | E4 Treasurer | Expense records | P0 |
| F0-25 | E4 Treasurer | Payment verify or reject decision | P0 |
| F0-26 | E4 Treasurer | Borrowing and repayment records | P0 |
| F0-27 | P0 | Payment audit, ledger, collection totals | E4 Treasurer |
| F0-28 | E5 PIO | Announcement content | P0 |
| F0-29 | P0 | Announcement list and status | E5 PIO |
| F0-30 | E6 Adviser | Verification, plan, resolution, dues, expense decisions | P0 |
| F0-31 | P0 | Pending adviser queues | E6 Adviser |
| F0-32 | E7 Dean | Plan and resolution decisions | P0 |
| F0-33 | P0 | Pending dean items | E7 Dean |
| F0-34 | E8 Director | Plan, report, and resolution decisions | P0 |
| F0-35 | P0 | Pending director items | E8 Director |
| F0-36 | E9 OVPSAS | College, program, organization, director, period, final approval | P0 |
| F0-37 | P0 | Directories and pending approvals | E9 OVPSAS |
| F0-38 | P0 | Setup and notification email | E10 Email Service |
| F0-39 | E10 Email Service | Delivery result | P0 |

---

## 3. Level 1: Major Processes

### 3.1 Process hierarchy summary

| Process | Level 2 subprocesses | Level 3 provided |
|---|---|---|
| P1 Manage Accounts and Access | 9 | Yes, through 2.1 and 3.1 |
| P2 Register and Verify Students | 9 | Yes, 3.1 |
| P3 Administer Colleges, Organizations, and Academic Periods | 10 | No |
| P4 Manage Membership and Officers | 11 | No |
| P5 Manage Organization Plans | 7 | Yes, 3.2 |
| P6 Manage Meetings | 8 | No |
| P7 Manage Resolutions | 9 | Yes, 3.3 |
| P8 Manage Events and Attendance | 12 | Yes, 3.5 |
| P9 Manage Dues and Clearance | 11 | Yes, 3.7 and 3.8 |
| P10 Process and Verify Payments | 12 | Yes, 3.4 |
| P11 Manage Financial Ledger and Borrowings | 11 | No |
| P12 Manage Announcements | 5 | No |
| P13 Generate Reports and Exports | 8 | Yes, 3.6 |
| P14 Manage Notifications and Email | 4 | No |

### 3.2 Level 1 processes

| ID | Process | Primary actors | Input flows | Output flows | Data stores |
|---|---|---|---|---|---|
| P1 | Manage Accounts and Access | All users | Registration, credentials, setup token, profile changes | Session, account state, profile | D1, D2, D3, D5, D20 |
| P2 | Register and Verify Students | Student, Adviser | ID and COR, verification decision, resubmission | Verification status, email | D1, D2, D3, D20 |
| P3 | Administer Colleges, Organizations, and Academic Periods | OVPSAS | College, program, organization, director, period data | Directories, active period | D1, D4, D5, D6 |
| P4 | Manage Membership and Officers | President, Adviser, Secretary | Member data, invites, role changes, unlock | Roster, officer accounts, stats | D1, D2, D3, D4, D10, D11 |
| P5 | Manage Organization Plans | Secretary, President, Adviser, Dean, Director, OVPSAS | Plan content, attachments, decisions | Plan status, approved plan | D6, D7, D20, D21 |
| P6 | Manage Meetings | President, members, OVPSAS | Meeting details, RSVP, attendance | Meeting records, unread counts | D3, D6, D8, D21 |
| P7 | Manage Resolutions | Secretary, President, Adviser, Dean, Director, OVPSAS | Resolution content, decisions, signatures | Resolution status, adopted list | D7, D8, D9, D20, D21 |
| P8 | Manage Events and Attendance | Secretary, students, Treasurer | Event details, QR scans, manual attendance, fines | Events, attendance, fines | D3, D6, D9, D10, D11, D12 |
| P9 | Manage Dues and Clearance | President, Adviser, Treasurer, Student | Collection setup, due dates, approvals | Dues records, clearance status | D3, D6, D9, D13, D14, D19 |
| P10 | Process and Verify Payments | Student, Treasurer | GCash reference, receipts, cash entries, decisions | Payment status, receipt | D3, D12, D13, D14, D20 |
| P11 | Manage Financial Ledger and Borrowings | Treasurer, Adviser | Expenses, borrowings, repayments, approvals | Ledger entries, balances | D7, D13, D14, D15, D16, D17 |
| P12 | Manage Announcements | PIO, President | Announcement content, schedule | Published announcements | D4, D18 |
| P13 | Generate Reports and Exports | Secretary, Treasurer, Adviser, Director, OVPSAS | Report request, report content, photos | PDF, CSV, print, report records | D3, D7, D8, D9, D10, D11, D13, D14, D15, D20 |
| P14 | Manage Notifications and Email | All users, Email Service | Seen actions, state changes | Badges, emails, realtime events | D1, D7, D9, D13, D21 |

---

## 4. Data Store Dictionary

| ID | Data store | Model or collection | Key data | Period aware |
|---|---|---|---|---|
| D1 | User accounts | `User` | Name, email, password hash, role, organization, verification status, notification seen state | No |
| D2 | Student profiles | `StudentProfile` | Student ID, college, program, year level, section, contact, birth date, verification docs | No |
| D3 | Organization members | `MemberOrganization` | Organization, name, email, ID number, role, year, program, section, account flag, verification status | No |
| D4 | Organizations | `OrganizationModels` | Name, acronym, college, adviser, president, email, e-wallet, type, parent, status | No |
| D5 | Colleges and programs | `College` | College name, code, program list | No |
| D6 | Academic periods | `AcademicPeriodSettings` | Mode, academic year, semester, updated by, updated at | Yes |
| D7 | Organization documents | `OrganizationDocument` | Document type, academic year, semester, status, content, attachments, photos, roster photos, remarks | Yes |
| D8 | Meetings | `Meeting` | Organization, title, program or service, schedule, venue, audience, target year, attendance, joins, viewed by | Yes by date |
| D9 | Resolutions | `Resolution` | Resolution number, academic year, meeting, title, subject, proposal, status, remarks, signatures | Yes |
| D10 | Events | `Event` | Organization, source resolution, title, dates, venue, category, audience, expected attendees, status, schedule, QR tokens | Yes by date |
| D11 | Event attendance | `EventAttendance` | Event, member, checkpoint, date, status, method, scan time | Yes by event |
| D12 | Attendance fines | `AttendanceFine` | Event, member, amount, status, payment reference | Yes by event |
| D13 | Dues collections | `Fee` | Title, category, amount, target year level, due date, clearance flag, status, period, allocations | Yes |
| D14 | Payments | `Payment` | Student, fee, amount, reference number, receipt URL, method, status, verifier, paid date, remittance | Yes |
| D15 | Financial transactions | `Transaction` | Particulars, category, amount, OR number, fund source, receipt, status, period | Yes |
| D16 | Fund borrowings | `FundBorrowing` | Organization, source collection, amount, status, received date | Yes |
| D17 | Fund repayments | `FundRepayment` | Borrowing, amount, date, status | Yes |
| D18 | Announcements | `Announcement` | Organization, title, body, audience, publish time, status | No |
| D19 | Student fee archive | `StudentFeeArchive` | Student, fee snapshot, academic year, semester, status | Yes |
| D20 | Uploaded files | File system under `uploads` | ID, COR, receipts, resolution attachments, report photos, signatures | No |
| D21 | Notification state | `User.notificationSeenAt` | Last seen timestamps for resolutions, dues, annual report, activity plan | No |

---

## 5. Level 1 Data Flow Register

Use this table for the arrows between entities, processes, and stores at Level 1.

| ID | From | Data flow | To | Notes |
|---|---|---|---|---|
| F1-01 | E1 Student | Registration form | P1 | Includes college, program, year, section, ID number, contact, email |
| F1-02 | E1 Student | Login credentials | P1 | Email and password |
| F1-03 | P1 | Session and role | E1 to E9 | JWT and role context |
| F1-04 | E1 Student | ID and COR | P2 | Non-institutional emails only |
| F1-05 | E6 Adviser | Verification decision | P2 | Approve or reject with remarks |
| F1-06 | P2 | Verification status and email | E1 Student | Pending, verified, rejected |
| F1-07 | E9 OVPSAS | College, program, organization, director data | P3 | Administrative records |
| F1-08 | E9 OVPSAS | Academic period setting | P3 | Mode, year, semester |
| F1-09 | P3 | Active academic period | P5 to P13 | Published to all period-aware modules |
| F1-10 | E2 President | Member and officer changes | P4 | Add, update, delete, promote |
| F1-11 | E6 Adviser | Verification and unlock actions | P4 | Roster management |
| F1-12 | P4 | Roster and attendance stats | E2 President, E3 Secretary | Member list and turnout |
| F1-13 | E3 Secretary | Plan content and attachments | P5 | Draft or revision |
| F1-14 | E2 President, E6 Adviser, E7 Dean, E8 Director, E9 OVPSAS | Plan decision | P5 | Approve or reject with remarks |
| F1-15 | P5 | Plan status and approved plan | E2 to E9 | Gate for meetings and resolutions |
| F1-16 | E2 President | Meeting details and attendance | P6 | Create, update, end, record attendance |
| F1-17 | E1 Student | Meeting RSVP | P6 | Join or leave |
| F1-18 | P6 | Meeting schedule and status | E1 Student, E2 President | Upcoming and past meetings |
| F1-19 | E3 Secretary | Resolution content and attachments | P7 | Draft, revise, submit |
| F1-20 | E2 President, E6 Adviser, E7 Dean, E8 Director, E9 OVPSAS | Resolution decision | P7 | Approve or reject with remarks |
| F1-21 | P7 | Resolution status and remarks | E3 Secretary | Returned or adopted |
| F1-22 | P7 | Adopted resolution | P8 | Required before creating an event |
| F1-23 | E3 Secretary | Event and attendance setup | P8 | Event dates, QR, manual attendance, fines |
| F1-24 | E1 Student | Join and QR scan | P8 | Attendance record |
| F1-25 | P8 | Attendance and fines | E1 Student, E3 Secretary, E4 Treasurer | Present, absent, unpaid, waived |
| F1-26 | E2 President | Collection setup | P9 | Amount, target, due date, clearance flag |
| F1-27 | E6 Adviser | Collection decision | P9 | Approve or reject |
| F1-28 | P9 | Dues assessment and clearance | E1 Student | Amount due and status |
| F1-29 | E1 Student | GCash reference and receipt | P10 | 13-digit reference |
| F1-30 | E4 Treasurer | Cash entry and verification decision | P10 | Verify or reject |
| F1-31 | P10 | Payment status and receipt | E1 Student, E4 Treasurer | Pending, verified, rejected |
| F1-32 | E4 Treasurer | Expense, borrowing, repayment | P11 | With receipt and OR number |
| F1-33 | E6 Adviser | Expense decision | P11 | Approve or reject |
| F1-34 | P11 | Ledger and balances | E4 Treasurer, E2 President | Collections, expenses, available funds |
| F1-35 | E5 PIO | Announcement content | P12 | Draft, scheduled, published |
| F1-36 | P12 | Announcement feed | E1 to E5 | Visible announcements |
| F1-37 | E3 Secretary | Accomplishment report content | P13 | Generated draft plus edits and photos |
| F1-38 | E4 Treasurer | Report request | P13 | Period and report type |
| F1-39 | P13 | PDF, CSV, print output | E3 Secretary, E4 Treasurer, E9 OVPSAS | Report files |
| F1-40 | P14 | Email message | E10 Email Service | Setup and review notices |
| F1-41 | E10 Email Service | Delivery result | P14 | Success or failure log |
| F1-42 | P14 | Badge counts and realtime event | E1 to E9 | Notification updates |
| F1-43 | P1 to P13 | Read and write requests | D1 to D21 | See CRUD matrix in Section 8 |

---

## 6. Level 2: Process Decomposition

### 6.1 P1 Manage Accounts and Access

| ID | Subprocess | Input | Output | Stores |
|---|---|---|---|---|
| 1.1 | Register student account | Registration form, password | New account, student profile, roster row | D1, D2, D3, D5 |
| 1.2 | Detect email domain | Email address | Institutional or non-institutional classification | None |
| 1.3 | Issue setup token | New account | Setup token and link | D1 |
| 1.4 | Authenticate login | Email, password | Session token, role, organization | D1 |
| 1.5 | Set up account password | Setup token, new password | Active account | D1 |
| 1.6 | Recover or reset password | Email, reset token, new password | Reset link, updated password | D1 |
| 1.7 | Update account and profile | Profile changes, avatar | Updated profile | D1, D2, D3, D20 |
| 1.8 | Resolve dual membership | User, organization context | Effective membership and role | D1, D3, D4 |
| 1.9 | Enforce role authorization | Request, session role | Allow or deny decision | D1 |

### 6.2 P2 Register and Verify Students

| ID | Subprocess | Input | Output | Stores |
|---|---|---|---|---|
| 2.1 | Validate registration documents | ID and COR files | Accepted or rejected files | D20 |
| 2.2 | Create pending verification record | Profile, documents | Pending verification entry | D1, D2, D3, D20 |
| 2.3 | List verification queue | Adviser organization, status filter | Counts and student list | D2, D3, D20 |
| 2.4 | Open verification document | Student, document type | ID or COR image | D20 |
| 2.5 | Approve verification | Student, decision | Verified status | D1, D2, D3 |
| 2.6 | Reject verification | Student, reason, remarks | Rejected status with remarks | D1, D2, D3 |
| 2.7 | Resubmit verification | New ID and COR | Return to pending | D1, D2, D3, D20 |
| 2.8 | Apply portal lock | Verification status | Allowed tab list | D1, D2, D3 |
| 2.9 | Notify student and adviser | Decision, student, organization | Email message | D1, D21, E10 |

### 6.3 P3 Administer Colleges, Organizations, and Academic Periods

| ID | Subprocess | Input | Output | Stores |
|---|---|---|---|---|
| 3.1 | Create, update, delete college | College data | College directory | D5 |
| 3.2 | Manage programs | Program data, college | Program list | D5 |
| 3.3 | Create, update, delete organization | Organization data, adviser | Organization record | D1, D4 |
| 3.4 | Create suborganization or class | Parent organization, class data | Class organization record | D4 |
| 3.5 | Manage director accounts | Director details | Director user account | D1, D4 |
| 3.6 | Update organization profile | E-wallet, adviser, status | Updated organization | D3, D4 |
| 3.7 | Set academic period | Mode, academic year, semester | Active academic period | D6 |
| 3.8 | Catalog academic periods | Active period, data periods | Selectable period list | D6, D7, D13, D14 |
| 3.9 | Publish period change | Updated period | Realtime period event | D6 |
| 3.10 | Read organization directory | Filters | Organization list | D4, D5 |

### 6.4 P4 Manage Membership and Officers

| ID | Subprocess | Input | Output | Stores |
|---|---|---|---|---|
| 4.1 | View roster | Organization, filters | Member list | D2, D3, D4 |
| 4.2 | Add member | Member details | Roster row | D2, D3, D4 |
| 4.3 | Update member | Member changes | Updated roster row | D1, D2, D3 |
| 4.4 | Delete member | Member ID | Removed roster row | D3 |
| 4.5 | Promote or demote officer | Member, position | Updated role | D1, D3 |
| 4.6 | Create officer account | Member, email | Officer user account | D1, D2, D3 |
| 4.7 | Send member invite | Member, email | Invite email | D3, D20, E10 |
| 4.8 | Look up student | Name, email, or ID | Matching student records | D2, D3 |
| 4.9 | Sync roster, adviser, and avatars | Organization | Reconciled roster | D2, D3, D4 |
| 4.10 | Set academic unlock | Member, unlock flag | Updated unlock state | D2, D3 |
| 4.11 | Compute attendance stats | Events, meetings, attendance | Attendance rate | D8, D10, D11 |

### 6.5 P5 Manage Organization Plans

| ID | Subprocess | Input | Output | Stores |
|---|---|---|---|---|
| 5.1 | Create plan | Plan content, attachments | Draft plan | D6, D7, D20 |
| 5.2 | Update plan | Edited content, attachments | Revised draft | D7, D20 |
| 5.3 | Submit plan | Draft plan | Pending President Review | D7, D21 |
| 5.4 | Review plan | Decision, remarks | Next status or Rejected | D7, D21 |
| 5.5 | Check plan status | Organization, academic year | Approved, pending, or missing | D6, D7 |
| 5.6 | Delete plan | Plan ID | Removed record and files | D7, D20 |
| 5.7 | Gate meetings and resolutions | Plan status | Allow or deny, program or service list | D7 |

### 6.6 P6 Manage Meetings

| ID | Subprocess | Input | Output | Stores |
|---|---|---|---|---|
| 6.1 | Create meeting | Title, program or service, date, venue, audience, target | Meeting record | D3, D6, D7, D8 |
| 6.2 | Update meeting | Meeting changes | Updated meeting | D8 |
| 6.3 | Join or leave meeting | RSVP action | Join record | D3, D8 |
| 6.4 | Mark meeting viewed | Meeting ID, user | Viewed state | D8, D21 |
| 6.5 | Record attendance | Attendance list | Final attendance | D3, D8 |
| 6.6 | End meeting | End action | Closed meeting | D8 |
| 6.7 | Delete meeting | Meeting ID | Removed meeting | D8 |
| 6.8 | List meetings | Period, audience, user | Meeting list and unread count | D6, D8 |

### 6.7 P7 Manage Resolutions

| ID | Subprocess | Input | Output | Stores |
|---|---|---|---|---|
| 7.1 | Create resolution | Meeting, title, subject, proposal, attachments | Draft resolution with number | D7, D8, D9, D20 |
| 7.2 | Update resolution | Edited content, attachments | Revised resolution | D9, D20 |
| 7.3 | Generate resolution number | Organization, academic year | Next resolution number | D9 |
| 7.4 | Submit resolution | Draft resolution | Pending President Review | D9, D21 |
| 7.5 | Review resolution | Decision, remarks | Next status or Rejected | D9, D21 |
| 7.6 | Resubmit resolution | Revised rejected resolution | Pending President Review | D9 |
| 7.7 | Provide signatures | Reviewer identity | Signature data | D1, D9 |
| 7.8 | List adopted resolutions | Organization, period | Adopted resolution list | D9 |
| 7.9 | Delete resolution | Resolution ID | Removed resolution and files | D9, D20 |

### 6.8 P8 Manage Events and Attendance

| ID | Subprocess | Input | Output | Stores |
|---|---|---|---|---|
| 8.1 | Create event from resolution | Adopted resolution, event dates | Event and attendance days | D9, D10 |
| 8.2 | Join event | Event ID, student | Participant record | D3, D10 |
| 8.3 | Configure attendance schedule | Checkpoints, time windows | Attendance schedule | D10 |
| 8.4 | Generate attendance QR | Checkpoint, window | QR token | D10, D11 |
| 8.5 | Revoke attendance QR | Token | Revoked token | D10, D11 |
| 8.6 | Scan attendance QR | Token, student | Attendance record | D3, D10, D11 |
| 8.7 | Record manual attendance | Member list, checkpoint | Attendance record | D3, D11 |
| 8.8 | Configure attendance fine | Amount, rule | Fine configuration | D10, D12 |
| 8.9 | Finalize attendance fines | Final attendance | Fine records | D11, D12 |
| 8.10 | Waive or unwaive fine | Fine ID, decision | Updated fine status | D12 |
| 8.11 | View attendance and fines | Event, organization | Attendance and fine list | D10, D11, D12 |
| 8.12 | Delete event | Event ID | Removed event, attendance, fines | D10, D11, D12 |

### 6.9 P9 Manage Dues and Clearance

| ID | Subprocess | Input | Output | Stores |
|---|---|---|---|---|
| 9.1 | Preview collection targets | Organization, year level | Target count and list | D3, D4 |
| 9.2 | Create dues collection | Adopted resolution dues plan, due date, clearance flag | Collection and allocations | D3, D6, D9, D13 |
| 9.3 | Update collection and due date | Collection changes | Updated collection | D13 |
| 9.4 | Review collection | Adviser decision, remarks | Approved or rejected collection | D13, D21 |
| 9.5 | Archive, restore, delete collection | Collection ID, action | Updated collection state | D13, D19 |
| 9.6 | Compute collection progress | Collections, payments | Collected amount and balance | D13, D14 |
| 9.7 | Refresh target roster | New members, collection | Updated allocations | D3, D13 |
| 9.8 | Compute clearance | Collections, payments | Clearance status | D13, D14 |
| 9.9 | List borrowing sources | Active collections | Aggregate borrowing sources | D13 |
| 9.10 | Auto-archive expired collections | Due dates | Archived collections | D13, D19 |
| 9.11 | Snapshot fee archive | Period change, collections | Archived student fee snapshot | D19 |

### 6.10 P10 Process and Verify Payments

| ID | Subprocess | Input | Output | Stores |
|---|---|---|---|---|
| 10.1 | Submit GCash payment | Fee, 13-digit reference, receipt | Pending payment | D13, D14, D20 |
| 10.2 | Upload receipt | Receipt image | Stored receipt URL | D14, D20 |
| 10.3 | Submit bulk payment | Selected fees, reference, receipt | Multiple pending payments | D13, D14 |
| 10.4 | Verify batch PDF | GCash statement PDF | Matched references, verified payments | D14, D20 |
| 10.5 | Record cash payment | Student, amount, OR number | Verified cash payment | D13, D14 |
| 10.6 | Record bulk cash payments | Student list, amounts | Multiple verified payments | D13, D14 |
| 10.7 | Record attendance fine payment | Fine, amount, method | Fine payment | D12, D14 |
| 10.8 | Collect class payment | Class member, parent fee | Class payment record | D3, D13, D14 |
| 10.9 | Remit class payment | Collected class payments | Remitted status | D14 |
| 10.10 | Verify or reject payment | Payment ID, decision, reason | Verified or rejected payment | D12, D13, D14 |
| 10.11 | List payment audit and own payments | Filters, student | Payment list | D14 |
| 10.12 | View payment receipt | Payment ID | Receipt file | D14, D20 |

### 6.11 P11 Manage Financial Ledger and Borrowings

| ID | Subprocess | Input | Output | Stores |
|---|---|---|---|---|
| 11.1 | Record expense | Particulars, category, amount, OR number, fund source, receipt | Pending expense | D13, D15, D16, D20 |
| 11.2 | Update expense | Expense changes | Updated expense | D15, D20 |
| 11.3 | Attach expense receipt | Receipt image | Stored receipt URL | D15, D20 |
| 11.4 | Review expense | Adviser decision, remarks | Approved or rejected expense | D15, D21 |
| 11.5 | List borrowings | Organization, status | Borrowing list | D16 |
| 11.6 | Confirm borrowing receipt | Borrowing ID | Received status and ledger entry | D15, D16 |
| 11.7 | Record repayment | Borrowing, amount, date | Repayment record | D16, D17 |
| 11.8 | Update repayment | Repayment changes | Updated repayment | D17 |
| 11.9 | List ledger | Period, filters | Transaction list | D13, D15, D16, D17 |
| 11.10 | Compute budget utilization | Approved plan, expenses | Utilization percentage | D7, D15 |
| 11.11 | Compute available funds | Collections, expenses | Available balance | D13, D14, D15 |

### 6.12 P12 Manage Announcements

| ID | Subprocess | Input | Output | Stores |
|---|---|---|---|---|
| 12.1 | Create announcement | Title, body, audience, schedule | Draft or scheduled announcement | D4, D18 |
| 12.2 | Update announcement | Announcement changes | Updated announcement | D18 |
| 12.3 | Auto-publish scheduled announcements | Due announcements | Published announcement | D18 |
| 12.4 | Delete announcement | Announcement ID | Removed announcement | D18 |
| 12.5 | List and read announcements | Organization, role | Visible announcement feed | D18 |

### 6.13 P13 Generate Reports and Exports

| ID | Subprocess | Input | Output | Stores |
|---|---|---|---|---|
| 13.1 | Generate accomplishment draft | Organization, period | Composed draft | D3, D7, D8, D9, D10, D11, D13, D14, D15 |
| 13.2 | Create or update accomplishment report | Draft, photos, roster photos | Report record | D7, D20 |
| 13.3 | Review accomplishment report | Decision, remarks | Next status or Rejected | D7, D21 |
| 13.4 | Compute treasurer report | Period, report type, filters | Report dataset | D13, D14, D15, D16, D17 |
| 13.5 | Export PDF | Dataset, assets | PDF file | D7, D20 |
| 13.6 | Export CSV | Dataset | CSV file | D13, D14, D15 |
| 13.7 | Print report | Dataset, layout | Print output | D7, D13, D14, D15 |
| 13.8 | Generate clearance PDF | Student clearance | Clearance PDF | D2, D13, D14 |

### 6.14 P14 Manage Notifications and Email

| ID | Subprocess | Input | Output | Stores |
|---|---|---|---|---|
| 14.1 | Compute notification counts | User, organization, seen state | Badge counts | D1, D7, D9, D13, D21 |
| 14.2 | Mark notifications seen | Tab keys | Updated seen timestamps | D1, D21 |
| 14.3 | Send transactional email | Setup or review message | Email message | D1, E10 |
| 14.4 | Push realtime update | State change | Websocket event | D1, D21 |

---

## 7. Level 3: Detailed Process Logic

### 7.1 Student registration and initial verification (P1 and P2)

| Step | Process or decision | Input | Output | Store or entity |
|---|---|---|---|---|
| 3.1.1 | Receive and validate registration form | College, organization, program, year, section, name, ID number, contact, birth date, email | Validation result | D5, D4 |
| 3.1.2 | Normalize section and ID number | Section input, ID input | `BSIT-1A`, 7-character ID | None |
| 3.1.3 | Detect email domain | Email address | Institutional or non-institutional | D5 |
| 3.1.4 | Validate ID and COR when non-institutional | ID and COR files | Accepted or rejected files | D20 |
| 3.1.5 | Check duplicates | Email, student ID, existing account | Conflict or clear | D1, D2, D3 |
| 3.1.6 | Create user and student profile | Validated form | New account and profile | D1, D2 |
| 3.1.7 | Upsert roster row | Student details | Member row with account flag | D3 |
| 3.1.8 | Set initial verification status | Email type | Verified or Pending | D1, D2, D3 |
| 3.1.9 | Generate setup token and link | New account | Setup link with expiry | D1 |
| 3.1.10 | Send setup email and adviser alert | Account, organization, status | Email message | E10, D21 |
| 3.1.11 | Student sets password | Setup token, password | Active account | D1 |
| 3.1.12 | Adviser reviews documents | ID and COR, decision | Approved or rejected | D2, D3, D20 |
| 3.1.13 | Apply rejection or resubmission | Remarks, new documents | Rejected or Pending | D1, D2, D3, D20 |
| 3.1.14 | Apply portal lock | Verification status | Overview and My Organization only when pending or rejected | D1, D2, D3 |

### 7.2 Organization plan review chain (5.4)

| Step | Actor | Current status | Decision | Next status | Store |
|---|---|---|---|---|---|
| 3.2.1 | Secretary | Draft or Rejected | Submit | Pending President Review | D7 |
| 3.2.2 | President | Pending President Review | Approve | Pending Adviser Review | D7 |
| 3.2.3 | Adviser | Pending Adviser Review | Approve | Pending Dean Review | D7 |
| 3.2.4 | Dean | Pending Dean Review | Approve | Pending Director Review | D7 |
| 3.2.5 | Director | Pending Director Review | Approve | Pending OVPSAS Review | D7 |
| 3.2.6 | OVPSAS | Pending OVPSAS Review | Approve | Approved | D7 |
| 3.2.7 | Any reviewer | Any pending status | Reject with remarks | Rejected | D7 |
| 3.2.8 | Secretary | Rejected | Edit and resubmit | Pending President Review | D7 |
| 3.2.9 | System | Approved | Unlock meetings and resolutions | Gate open | D7 |

Notes:

- The approved plan supplies the Program or Service list used by meetings.
- One plan exists per organization per academic year.

### 7.3 Resolution review chain (7.5)

| Step | Actor | Current status | Decision | Next status | Store |
|---|---|---|---|---|---|
| 3.3.1 | Secretary | Draft or Rejected | Submit | Pending President Review | D9 |
| 3.3.2 | President | Pending President Review | Approve | Pending Adviser Review | D9 |
| 3.3.3 | Adviser | Pending Adviser Review | Approve | Pending Dean Review | D9 |
| 3.3.4 | Dean | Pending Dean Review | Approve | Pending Director Review | D9 |
| 3.3.5 | Director | Pending Director Review | Approve | Pending OVPSAS Approval | D9 |
| 3.3.6 | OVPSAS | Pending OVPSAS Approval | Approve | Adopted | D9 |
| 3.3.7 | Any reviewer | Any pending status | Reject with remarks | Rejected | D9 |
| 3.3.8 | Secretary | Rejected | Edit and resubmit | Pending President Review | D9 |
| 3.3.9 | System | Adopted | Publish to event and dues creation | Available for P8 and P9 | D9 |

Notes:

- A resolution requires a meeting that has already been held or ended.
- Only adopted resolutions can create events or dues collections.
- Resolution numbers are sequential per organization and academic year.

### 7.4 Payment verification (10.10)

| Step | Process or decision | Input | Output | Store |
|---|---|---|---|---|
| 3.4.1 | Load payment for review | Payment ID, organization | Pending payment record | D14 |
| 3.4.2 | Validate scope | Payment organization, period, fee status | Valid or out of scope | D13, D14 |
| 3.4.3 | Validate reference format | Reference number | 13-digit reference or error | D14 |
| 3.4.4 | Check duplicate verified reference | Reference number | Duplicate or unique | D14 |
| 3.4.5 | Compare amount | Declared amount, fee allocation | Match or mismatch | D13, D14 |
| 3.4.6 | Inspect receipt | Receipt image | Acceptable or unclear | D20 |
| 3.4.7 | Apply verify decision | Approver, timestamp | Verified status | D14 |
| 3.4.8 | Apply reject decision | Reason, remarks | Rejected status | D14 |
| 3.4.9 | Update collection totals | Verified or rejected payment | Collected amount, balance | D13, D14 |
| 3.4.10 | Update clearance eligibility | Verified payment | Paid requirement | D13, D14 |
| 3.4.11 | Update fine status when applicable | Verified fine payment | Paid fine | D12 |
| 3.4.12 | Notify student | Payment status | Realtime update or email | E1, D21 |

### 7.5 Attendance QR scan (8.6)

| Step | Process or decision | Input | Output | Store |
|---|---|---|---|---|
| 3.5.1 | Receive scan request | QR token, student session | Scan context | D10 |
| 3.5.2 | Validate token | Token | Active or revoked | D10 |
| 3.5.3 | Validate checkpoint window | Current time, schedule | Open or closed | D10 |
| 3.5.4 | Validate participant | Student, event audience | Eligible or not eligible | D3, D10 |
| 3.5.5 | Check duplicate attendance | Student, event, checkpoint, date | Duplicate or new | D11 |
| 3.5.6 | Write attendance record | Scan context | Present record with method | D11 |
| 3.5.7 | Update attendance summary | Attendance record | Present count | D10, D11 |
| 3.5.8 | Return result | Attendance record | Success, duplicate, or expired | E1 |

### 7.6 Accomplishment report generation (13.1)

| Step | Process or decision | Input | Output | Store |
|---|---|---|---|---|
| 3.6.1 | Resolve academic period | Organization, selected period | Period range | D6 |
| 3.6.2 | Load approved plan | Organization, academic year | Programs, services, budgets | D7 |
| 3.6.3 | Load events and attendance | Period range | Activities and turnout | D10, D11 |
| 3.6.4 | Load meetings | Period range | Meeting list and attendance | D8 |
| 3.6.5 | Load adopted resolutions | Period range | Resolution list | D9 |
| 3.6.6 | Load financial summary | Period range | Collections, disbursements, utilization | D13, D14, D15 |
| 3.6.7 | Load officer roster and photos | Organization | Officers and images | D3, D20 |
| 3.6.8 | Compose narrative sections | All loaded data | Editable draft | None |
| 3.6.9 | Attach proof photos | Activity photos, captions | Photo documentation | D7, D20 |
| 3.6.10 | Save report | Draft, photos, roster | Report record | D7, D20 |
| 3.6.11 | Review report | Adviser, Director, OVPSAS decisions | Next status or Approved | D7, D21 |

Report sections produced:

| Section | Source data |
|---|---|
| Cover | Organization, academic year, semester, signatories |
| Officer roster | Member records with officer roles |
| Introduction | Organization profile and plan |
| Highlights | Events and resolutions in the period |
| Programs and Services | Approved plan projects |
| Activities Conducted | Events in the period |
| Photo Documentation | Activity photos and captions |
| Meetings Conducted | Meetings in the period |
| Resolutions Passed | Adopted resolutions |
| Financial Highlights | Collections, expenses, utilization |
| Challenges and Recommendations | Editable field |
| Conclusion | Generated summary |
| Signatories | Secretary, President, Adviser |

### 7.7 Dues collection creation and target resolution (9.2)

| Step | Process or decision | Input | Output | Store |
|---|---|---|---|---|
| 3.7.1 | Open collection form | Organization, academic period | Empty collection form | D4, D6 |
| 3.7.2 | Preview targets | Organization, year level | Target members | D3, D4 |
| 3.7.3 | Validate source | Adopted resolution dues plan | Valid or invalid source | D9 |
| 3.7.4 | Load authoritative collection fields | Resolution dues plan, active period | Title, category, amount, target year level | D9, D6 |
| 3.7.5 | Set collection controls | Due date, clearance flag | Collection draft | D13 |
| 3.7.6 | Create allocations | Target members, amount | Per-member allocations | D13 |
| 3.7.7 | Submit for adviser review | Collection draft | Pending adviser status | D13, D21 |
| 3.7.8 | Adviser decision | Approve or reject | Active or Rejected | D13, D21 |
| 3.7.9 | Publish to students | Active collection | Fee assessment | E1, D13 |
| 3.7.10 | Auto-archive expired collection | Due date | Archived collection | D13, D19 |
| 3.7.11 | Refresh allocations on roster change | New member | Added allocation | D3, D13 |

### 7.8 Clearance computation (9.8)

| Step | Process or decision | Input | Output | Store |
|---|---|---|---|---|
| 3.8.1 | Load clearance collections | Organization, period | Collections with clearance flag | D13 |
| 3.8.2 | Load student allocations | Student, collections | Amount due per collection | D13 |
| 3.8.3 | Load verified payments | Student, collections | Paid amount | D14 |
| 3.8.4 | Compare requirement and payment | Allocation, verified payment | Paid or unpaid | D13, D14 |
| 3.8.5 | Derive clearance status | Requirement results | Cleared, Pending (n), or Not yet available | None |
| 3.8.6 | Generate clearance PDF | Clearance status, student profile | PDF file | D2, D13, D14 |

### 7.9 Level 4 applicability

| Candidate | Level 4 needed | Reason |
|---|---|---|
| Login and JWT validation | No | Middleware detail, not a business process |
| Database queries | No | Implementation detail |
| PDF rendering commands | No | Output rendering detail |
| Email transport | No | Handled by the external email service |

Level 3 is the deepest useful decomposition for this system.

---

## 8. CRUD Matrix

Legend: C = Create, R = Read, U = Update, D = Delete, blank = no access.

### 8.1 Core stores D1 to D11

| Process | D1 Users | D2 Profiles | D3 Members | D4 Organizations | D5 Colleges | D6 Periods | D7 Documents | D8 Meetings | D9 Resolutions | D10 Events | D11 Attendance |
|---|---|---|---|---|---|---|---|---|---|---|---|
| P1 Accounts | CRUD | RU | RU | R | R | | | | | | |
| P2 Verification | RU | RU | RU | R | R | | | | | | |
| P3 Administration | CRUD | | R | CRUD | CRUD | CRU | R | | | | |
| P4 Membership | CRU | CRU | CRUD | R | | R | | | | R | R |
| P5 Plans | | | | R | | R | CRUD | | | | |
| P6 Meetings | | | R | R | | R | R | CRUD | | | |
| P7 Resolutions | R | | R | R | | R | R | R | CRUD | | |
| P8 Events | | | R | R | | R | | | R | CRUD | CRUD |
| P9 Dues | | | R | R | | R | | | R | | |
| P10 Payments | | | R | R | | | | | | | R |
| P11 Finance | | | | R | | | R | | | | |
| P12 Announcements | | | | R | | | | | | | |
| P13 Reports | | R | R | R | | R | CRUD | R | R | R | R |
| P14 Notifications | RU | | | R | | | R | | R | | |

### 8.2 Financial, archive, and support stores D12 to D21

| Process | D12 Fines | D13 Dues | D14 Payments | D15 Transactions | D16 Borrowings | D17 Repayments | D18 Announcements | D19 Fee Archive | D20 Files | D21 Notifications |
|---|---|---|---|---|---|---|---|---|---|---|
| P1 Accounts | | | | | | | | | R | |
| P2 Verification | | | | | | | | | CRUD | R |
| P3 Administration | | R | R | | | | | | | |
| P4 Membership | | | | | | | | | R | |
| P5 Plans | | | | | | | | | CRUD | RU |
| P6 Meetings | | | | | | | | | | RU |
| P7 Resolutions | | | | | | | | | CRUD | RU |
| P8 Events | CRUD | | | | | | | | | |
| P9 Dues | | CRUD | R | | | | | CRUD | | |
| P10 Payments | RU | RU | CRUD | | | | | | CRUD | |
| P11 Finance | | R | R | CRUD | CRUD | CRUD | | | CRUD | RU |
| P12 Announcements | | | | | | | CRUD | | | |
| P13 Reports | | R | R | R | R | R | | | CRUD | RU |
| P14 Notifications | | R | | | | | | | | CRUD |

---

## 9. Data Element Definitions

### 9.1 Key data elements

| Data element | Definition | Rule |
|---|---|---|
| Student ID number | Official student identifier | Exactly 7 characters |
| Section | Program, year, and letter | Format `BSIT-1A` |
| Contact number | Mobile number | Exactly 11 digits |
| GCash reference | Payment reference from the receipt | Exactly 13 digits |
| Academic year | School year pair | `YYYY-YYYY`, consecutive years |
| Semester | Term within the academic year | 1st Semester, 2nd Semester, Summer |
| Money | Currency amount | Comma separators, two decimals |
| Resolution number | Sequential control number | Per organization and academic year |
| Verification status | Membership state | Pending, Verified, Rejected |
| Document status | Workflow state | Pending stage name, Approved, Rejected |
| Payment status | Payment state | PENDING_MANUAL_REVIEW, VERIFIED, REJECTED |
| Collection status | Dues state | Pending adviser, Active, Archived, Rejected |
| Fine status | Attendance fine state | Unpaid, Paid, Waived |
| Period state | Period label | Current, Archived, Upcoming |

### 9.2 Workflow status values

| Workflow | Status sequence |
|---|---|
| Student verification | Pending -> Verified or Rejected -> Pending on resubmit |
| Organization plan | Pending President Review -> Pending Adviser Review -> Pending Dean Review -> Pending Director Review -> Pending OVPSAS Review -> Approved |
| Accomplishment report | Pending Adviser Review -> Pending Director Review -> Pending OVPSAS Review -> Approved |
| Resolution | Pending President Review -> Pending Adviser Review -> Pending Dean Review -> Pending Director Review -> Pending OVPSAS Approval -> Adopted |
| Rejection | Any pending stage -> Rejected with remarks -> resubmission |
| Payment | Pending manual review -> Verified or Rejected |
| Dues collection | Pending adviser -> Active -> Archived |
| Expense | Pending -> Approved or Rejected |
| Announcement | Draft -> Scheduled -> Published -> Archived |

---

## 10. Drawing Guide

### 10.1 Suggested layout

| Canvas area | Elements |
|---|---|
| Top row | External entities E1 to E9, grouped as student side, organization side, and review side |
| Center | P0 for Level 0, then P1 to P14 for Level 1 |
| Bottom row | Data stores D1 to D21 grouped by module |
| Right edge | Email Service E10 |
| Arrows | Label with flow names from Section 5 |

### 10.2 Grouping for readability

| Group | Processes | Stores |
|---|---|---|
| Access and identity | P1, P2, P4, P14 | D1, D2, D3, D20, D21 |
| Administration | P3 | D4, D5, D6 |
| Governance documents | P5, P6, P7 | D7, D8, D9, D20 |
| Activities | P8, P12 | D10, D11, D12, D18 |
| Finance | P9, P10, P11, P13 | D13, D14, D15, D16, D17, D19 |

### 10.3 Level 2 drawing order

1. Draw the parent process as a single Gane and Sarson rounded rectangle, with the process ID in the top strip.
2. Place the data stores used by the subprocesses below the parent.
3. Place the actors that trigger each subprocess on the left and right.
4. Connect subprocesses in workflow order.
5. Label every arrow with the input or output name from the Level 2 table.
6. For review chains, use the Level 3 step tables as a vertical sequence.

### 10.4 Consistency checks before finalizing

| Check | Rule |
|---|---|
| Every data store has at least one writer | Confirmed in the CRUD matrix |
| Every data store has at least one reader | Confirmed in the CRUD matrix |
| Every external entity has an input and an output | Confirmed in Section 2.3 |
| No process writes to an external entity directly | All outputs pass through a process |
| Every Level 2 subprocess traces to a Level 1 parent | Confirmed in Section 3.1 |
| Every Level 3 step traces to a Level 2 subprocess | Confirmed in Section 7 |
| No orphan flows | Every flow has a source and destination |

---

*End of DFD document.*
