from pathlib import Path
import re

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_ALIGN_VERTICAL
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Inches, Pt, RGBColor

BASE_DIR = Path(__file__).resolve().parent
ASSET_DIR = BASE_DIR / "assets"
OUTPUT = BASE_DIR / "SOMIS-System-Flow-and-Dashboard-Documentation.docx"

MAROON = "4A0E17"
GOLD = "D4AF37"
CREAM = "FFF8E1"
SLATE = "334155"
LIGHT = "F8FAFC"
GREEN = "047857"
ROSE = "BE123C"

doc = Document()

# ---------------------------------------------------------------------------
# Page setup and styles
# ---------------------------------------------------------------------------
section = doc.sections[0]
section.page_width = Cm(21.0)
section.page_height = Cm(29.7)
section.top_margin = Inches(1)
section.bottom_margin = Inches(1)
section.left_margin = Inches(0.9)
section.right_margin = Inches(0.9)

styles = doc.styles
normal = styles["Normal"]
normal.font.name = "Calibri"
normal.font.size = Pt(10.5)
normal.paragraph_format.space_after = Pt(6)
normal.paragraph_format.line_spacing = 1.15

for style_name, size, color, before, after in [
    ("Heading 1", 16, MAROON, 18, 8),
    ("Heading 2", 13, MAROON, 12, 6),
    ("Heading 3", 11.5, "7A610D", 10, 4),
]:
    style = styles[style_name]
    style.font.name = "Calibri"
    style.font.size = Pt(size)
    style.font.bold = True
    style.font.color.rgb = RGBColor.from_string(color)
    style.paragraph_format.space_before = Pt(before)
    style.paragraph_format.space_after = Pt(after)
    style.paragraph_format.keep_with_next = True

styles["Heading 1"].paragraph_format.page_break_before = True
styles["Heading 1"].paragraph_format.space_before = Pt(0)

# Header and footer
header = section.header
header_paragraph = header.paragraphs[0]
header_paragraph.text = "SOMIS  |  System Flow and Dashboard Documentation"
header_paragraph.alignment = WD_ALIGN_PARAGRAPH.RIGHT
for run in header_paragraph.runs:
    run.font.size = Pt(8)
    run.font.color.rgb = RGBColor.from_string("94A3B8")

footer = section.footer
footer_paragraph = footer.paragraphs[0]
footer_paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER


def add_field(paragraph, instruction, placeholder=""):
    run = paragraph.add_run()
    begin = OxmlElement("w:fldChar")
    begin.set(qn("w:fldCharType"), "begin")
    instr = OxmlElement("w:instrText")
    instr.set(qn("xml:space"), "preserve")
    instr.text = instruction
    separate = OxmlElement("w:fldChar")
    separate.set(qn("w:fldCharType"), "separate")
    text = OxmlElement("w:t")
    text.text = placeholder
    end = OxmlElement("w:fldChar")
    end.set(qn("w:fldCharType"), "end")
    run._r.append(begin)
    run._r.append(instr)
    run._r.append(separate)
    run._r.append(text)
    run._r.append(end)


footer_paragraph.add_run("Page ")
add_field(footer_paragraph, "PAGE", "1")
footer_paragraph.add_run(" of ")
add_field(footer_paragraph, "NUMPAGES", "1")
for run in footer_paragraph.runs:
    run.font.size = Pt(8)
    run.font.color.rgb = RGBColor.from_string("64748B")

# The cover page is a title page and should not show the running header,
# footer, or page number.
section.different_first_page_header_footer = True
section.first_page_header.paragraphs[0].text = ""
section.first_page_footer.paragraphs[0].text = ""


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
TABLE_COUNTER = 0


def shade(cell, color):
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:fill"), color)
    tc_pr.append(shd)


def set_cell_margins(cell, top=80, start=100, bottom=80, end=100):
    tc = cell._tc
    tc_pr = tc.get_or_add_tcPr()
    tc_mar = tc_pr.first_child_found_in("w:tcMar")
    if tc_mar is None:
        tc_mar = OxmlElement("w:tcMar")
        tc_pr.append(tc_mar)
    for tag, value in [("w:top", top), ("w:start", start), ("w:bottom", bottom), ("w:end", end)]:
        node = tc_mar.find(qn(tag))
        if node is None:
            node = OxmlElement(tag)
            tc_mar.append(node)
        node.set(qn("w:w"), str(value))
        node.set(qn("w:type"), "dxa")


def add_table(headers, rows, widths=None, caption=None, font_size=9):
    global TABLE_COUNTER
    table = doc.add_table(rows=1, cols=len(headers))
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.style = "Table Grid"
    table.autofit = False

    header_cells = table.rows[0].cells
    for index, header_text in enumerate(headers):
        cell = header_cells[index]
        cell.text = ""
        paragraph = cell.paragraphs[0]
        run = paragraph.add_run(header_text)
        run.bold = True
        run.font.size = Pt(font_size)
        run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
        paragraph.alignment = WD_ALIGN_PARAGRAPH.LEFT
        shade(cell, MAROON)
        cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
        set_cell_margins(cell)
        if widths:
            cell.width = Inches(widths[index])

    for row_index, row in enumerate(rows):
        cells = table.add_row().cells
        for col_index, value in enumerate(row):
            cell = cells[col_index]
            cell.text = ""
            paragraph = cell.paragraphs[0]
            run = paragraph.add_run(str(value))
            run.font.size = Pt(font_size)
            run.font.color.rgb = RGBColor.from_string(SLATE)
            paragraph.paragraph_format.space_after = Pt(2)
            cell.vertical_alignment = WD_ALIGN_VERTICAL.TOP
            set_cell_margins(cell)
            if row_index % 2 == 1:
                shade(cell, LIGHT)
            if widths:
                cell.width = Inches(widths[col_index])

    if caption:
        TABLE_COUNTER += 1
        clean_caption = re.sub(r"^Table\s+\d+\.\s*", "", caption)
        paragraph = doc.add_paragraph(
            f"Table {TABLE_COUNTER}. {clean_caption}", style="Caption"
        )
        paragraph.alignment = WD_ALIGN_PARAGRAPH.LEFT
    doc.add_paragraph().paragraph_format.space_after = Pt(2)
    return table


def add_bullets(items):
    for item in items:
        paragraph = doc.add_paragraph(item, style="List Bullet")
        paragraph.paragraph_format.space_after = Pt(2)


def add_numbered(items):
    for item in items:
        paragraph = doc.add_paragraph(item, style="List Number")
        paragraph.paragraph_format.space_after = Pt(2)


def add_figure(filename, caption, width=6.3):
    paragraph = doc.add_paragraph()
    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = paragraph.add_run()
    run.add_picture(str(ASSET_DIR / filename), width=Inches(width))
    caption_paragraph = doc.add_paragraph(caption, style="Caption")
    caption_paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER


def add_callout(text, fill=CREAM, border=GOLD):
    table = doc.add_table(rows=1, cols=1)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    cell = table.rows[0].cells[0]
    cell.text = ""
    paragraph = cell.paragraphs[0]
    run = paragraph.add_run(text)
    run.font.size = Pt(9.5)
    run.font.color.rgb = RGBColor.from_string(SLATE)
    shade(cell, fill)
    set_cell_margins(cell, top=120, start=150, bottom=120, end=150)
    doc.add_paragraph().paragraph_format.space_after = Pt(2)


def add_gold_rule():
    paragraph = doc.add_paragraph()
    p_pr = paragraph._p.get_or_add_pPr()
    p_bdr = OxmlElement("w:pBdr")
    bottom = OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), "12")
    bottom.set(qn("w:space"), "6")
    bottom.set(qn("w:color"), GOLD)
    p_bdr.append(bottom)
    p_pr.append(p_bdr)
    paragraph.paragraph_format.space_after = Pt(10)


# ---------------------------------------------------------------------------
# Cover page
# ---------------------------------------------------------------------------
banner = doc.add_table(rows=1, cols=1)
banner.alignment = WD_TABLE_ALIGNMENT.CENTER
banner_cell = banner.rows[0].cells[0]
shade(banner_cell, MAROON)
set_cell_margins(banner_cell, top=500, start=350, bottom=500, end=350)
banner_cell.text = ""
p = banner_cell.paragraphs[0]
p.alignment = WD_ALIGN_PARAGRAPH.CENTER
run = p.add_run("SOMIS")
run.font.name = "Calibri"
run.font.size = Pt(44)
run.font.bold = True
run.font.color.rgb = RGBColor.from_string(GOLD)
p2 = banner_cell.add_paragraph()
p2.alignment = WD_ALIGN_PARAGRAPH.CENTER
run2 = p2.add_run("Student Organization Management Information System")
run2.font.size = Pt(14)
run2.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)

doc.add_paragraph().paragraph_format.space_after = Pt(24)

title = doc.add_paragraph()
title.alignment = WD_ALIGN_PARAGRAPH.CENTER
run = title.add_run("System Flow and\nDashboard Documentation")
run.font.size = Pt(28)
run.font.bold = True
run.font.color.rgb = RGBColor.from_string(MAROON)

subtitle = doc.add_paragraph()
subtitle.alignment = WD_ALIGN_PARAGRAPH.CENTER
run = subtitle.add_run("Thesis Documentation")
run.font.size = Pt(14)
run.font.color.rgb = RGBColor.from_string("7A610D")

add_gold_rule()

for text, size, color in [
    ("Marinduque State University", 12, SLATE),
    ("Version 1.0  |  December 2026", 11, "64748B"),
]:
    paragraph = doc.add_paragraph()
    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = paragraph.add_run(text)
    run.font.size = Pt(size)
    run.font.color.rgb = RGBColor.from_string(color)

doc.add_paragraph().paragraph_format.space_after = Pt(30)

cover_note = doc.add_paragraph()
cover_note.alignment = WD_ALIGN_PARAGRAPH.CENTER
run = cover_note.add_run(
    "This document describes the implemented end-to-end system flow, "
    "dashboard functions, user roles, approval chains, status lifecycles, "
    "and business rules of SOMIS."
)
run.font.size = Pt(10.5)
run.font.color.rgb = RGBColor.from_string(SLATE)
run.italic = True

# ---------------------------------------------------------------------------
# Document control and contents
# ---------------------------------------------------------------------------
doc.add_heading("Document Control", level=1)
add_table(
    ["Item", "Details"],
    [
        ["Document title", "SOMIS System Flow and Dashboard Documentation"],
        ["Document type", "Thesis system documentation"],
        ["Version", "1.0"],
        ["Date", "December 2026"],
        ["System", "Student Organization Management Information System (SOMIS)"],
        ["Institution", "Marinduque State University"],
        ["Prepared for", "Thesis documentation and system turnover"],
        ["Related documents", "SOMIS User Manual; SOMIS Data Flow Diagram (DFD)"],
        ["Scope", "Implemented web application flows, dashboards, roles, approval chains, and business rules"],
    ],
    widths=[1.7, 4.6],
    caption="Table 1. Document control information.",
)

doc.add_heading("Table of Contents", level=1)
toc_paragraph = doc.add_paragraph()
add_field(
    toc_paragraph,
    'TOC \\o "1-3" \\h \\z \\u',
    "Right-click here and choose Update Field to build the table of contents.",
)
note = doc.add_paragraph(
    "Note: In Microsoft Word, right-click the table of contents and choose Update Field, "
    "then Update entire table to refresh page numbers."
)
note.runs[0].italic = True
note.runs[0].font.size = Pt(9)
note.runs[0].font.color.rgb = RGBColor.from_string("64748B")

# ---------------------------------------------------------------------------
# 1. Introduction
# ---------------------------------------------------------------------------
doc.add_heading("1. Introduction", level=1)
doc.add_heading("1.1 Purpose of the Document", level=2)
doc.add_paragraph(
    "This document explains how SOMIS works from end to end. It describes the "
    "users, dashboards, approval chains, records, statuses, and business rules "
    "that make up the system. It is written for thesis documentation, system "
    "orientation, and future maintenance."
)
doc.add_paragraph(
    "The document focuses on two questions: how a record moves through the "
    "system, and what each dashboard allows a user to do. It does not replace "
    "the User Manual, which gives step-by-step instructions, or the Data Flow "
    "Diagram, which lists the detailed data stores and data flows."
)

doc.add_heading("1.2 System Background", level=2)
doc.add_paragraph(
    "Student organizations handle membership, plans, meetings, resolutions, "
    "dues, payments, events, attendance, and clearance. When these records are "
    "kept in separate forms and spreadsheets, approvals are hard to trace, "
    "dues targets are inconsistent, and reports take time to prepare."
)
doc.add_paragraph(
    "SOMIS centralizes these records in one role-based web application. Each "
    "organization has a roster, officers, an annual plan, meetings, "
    "resolutions, dues collections, and a financial record. Each action is "
    "limited by role, academic period, and record status."
)

doc.add_heading("1.3 Objectives", level=2)
add_bullets(
    [
        "Provide one official record for student membership, organization documents, resolutions, dues, payments, and clearance.",
        "Enforce sequential approval chains from the organization to OVPSAS.",
        "Keep academic-period data separate and make past periods read-only.",
        "Give each role a dashboard that shows only the tasks and records relevant to that role.",
        "Preserve payment and approval history for audit.",
        "Update dashboards automatically through realtime events.",
    ]
)

doc.add_heading("1.4 Scope and Coverage", level=2)
doc.add_paragraph(
    "The document covers the implemented web application: registration and "
    "verification, organization and roster management, the annual Organization "
    "Plan, meetings, resolutions, events and attendance, dues collections, "
    "payments, treasury, clearance, accomplishment reports, announcements, "
    "notifications, and realtime updates."
)
doc.add_paragraph(
    "It covers all implemented dashboards: Student, Organization President, "
    "Secretary, Treasurer, Public Information Officer, Faculty Adviser, "
    "Department Dean, SDO Director, OVPSAS Administrator, Class President, "
    "Class Treasurer, and Suborganization."
)

doc.add_heading("1.5 Intended Audience", level=2)
add_bullets(
    [
        "Thesis panel and advisers who need to understand the system flow.",
        "Developers and maintainers who need a functional map of the codebase.",
        "OVPSAS administrators and organization advisers who need to understand roles and approvals.",
        "Organization officers who need to understand where their records go after submission.",
    ]
)

doc.add_heading("1.6 How to Read This Document", level=2)
doc.add_paragraph(
    "Sections 2 to 5 explain the system, its architecture, its users, and its "
    "end-to-end flow. Section 6 lists the functions of every dashboard. "
    "Section 7 explains the core business rules. Sections 8 to 10 cover "
    "status lifecycles, security, and non-functional features. The appendices "
    "contain a role matrix, sample scenarios, and a glossary."
)

# ---------------------------------------------------------------------------
# 2. System Overview
# ---------------------------------------------------------------------------
doc.add_heading("2. System Overview", level=1)
doc.add_heading("2.1 What SOMIS Manages", level=2)
add_table(
    ["Area", "What the system manages"],
    [
        ["Membership", "Student registration, institutional and non-institutional verification, roster, officers, and account lock/unlock."],
        ["Organization records", "Organization profile, college, adviser, parent organization, suborganizations, and class organizations."],
        ["Planning", "Annual Organization Plan with vision, mission, backgrounder, projects, budgets, and review history."],
        ["Meetings", "Meeting schedule, plan-linked project, audience targeting, RSVP, attendance, and viewed status."],
        ["Resolutions", "Activity and collection proposals, numbering, attachments, review chain, electronic signatures, and adoption."],
        ["Events", "Event schedule, attendance days and checkpoints, QR attendance, manual attendance, and fines."],
        ["Dues", "Resolution-based and direct collections, target snapshots, adviser approval, due dates, archive, restore, and close."],
        ["Payments", "GCash reference and receipt, cash payments, bulk and OCR-assisted verification, rejection reasons, and audit."],
        ["Treasury", "Financial ledger, expenses, budgets, borrowings, repayments, collection balances, and reports."],
        ["Clearance", "Annual requirements from dues and fines, exemptions, clearance status, and PDF unlock."],
        ["Communication", "Announcements, notification badges, and realtime dashboard updates."],
        ["Reporting", "Accomplishment reports, financial reports, dues master list, liquidation, and CSV/PDF exports."],
    ],
    widths=[1.6, 4.7],
    caption="Table 2. Main areas managed by SOMIS.",
)

doc.add_heading("2.2 Core Design Principles", level=2)
add_table(
    ["Principle", "How it is applied"],
    [
        ["Role-based access", "Every dashboard and API action is limited by role. Students see their own records; officers see their organization; reviewers see only their stage."],
        ["Sequential approval", "Plans, reports, resolutions, dues, and expenses move through a fixed chain. A later reviewer cannot act until the previous reviewer approves."],
        ["Academic-period scoping", "Every dashboard uses the active academic period. Past periods are read-only, and future periods are not selectable."],
        ["Separation of duties", "The secretary prepares records, the president reviews, the adviser approves, the treasurer verifies payments, and OVPSAS gives final approval."],
        ["Auditability", "Approved records, review signatures, timestamps, payment proofs, and closed collections remain in the database."],
        ["Snapshot-based targeting", "A dues collection stores the eligible members at creation time so later roster changes do not silently change the expected amount."],
        ["Realtime updates", "Dashboard lists subscribe to realtime events and refresh when a related record changes."],
        ["Explicit status rules", "Actions are allowed only in specific statuses. The interface hides invalid actions, and the API rejects them."],
    ],
    widths=[1.7, 4.6],
    caption="Table 3. Core design principles.",
)

doc.add_heading("2.3 High-Level System Flow", level=2)
add_figure(
    "system_flow.png",
    "Figure 1. SOMIS end-to-end system flow from registration to clearance and reporting.",
)
doc.add_paragraph(
    "The system flow follows the life of a student organization record. A student "
    "registers, verifies membership, and joins the organization roster. The "
    "organization prepares an annual plan, holds meetings, and adopts "
    "resolutions. Adopted resolutions can produce events or dues collections. "
    "Students pay dues, the treasurer verifies payments, and the financial "
    "records feed reports and annual clearance."
)
add_numbered(
    [
        "Registration creates the student account, academic profile, and roster row.",
        "Verification checks non-institutional students before they can join dues and events.",
        "Organization setup assigns officers, adviser, parent organization, and class relationships.",
        "The annual Organization Plan is prepared, reviewed, and approved before meetings and resolutions can use it.",
        "Meetings record attendance and provide the basis for activity resolutions.",
        "Resolutions are reviewed and adopted; adopted resolutions authorize events and dues collections.",
        "Dues collections are approved by the adviser, paid by students, verified by the treasurer, and recorded in the ledger.",
        "Clearance and reports use verified payments and completed requirements for the academic year.",
    ]
)

# ---------------------------------------------------------------------------
# 3. System Architecture
# ---------------------------------------------------------------------------
doc.add_heading("3. System Architecture", level=1)
doc.add_heading("3.1 Architecture Overview", level=2)
add_figure(
    "architecture.png",
    "Figure 2. SOMIS system architecture.",
)
doc.add_paragraph(
    "SOMIS uses a three-tier web architecture. A React single-page application "
    "provides the role-based portals. An Express REST API enforces authentication, "
    "authorization, validation, and business rules. MongoDB stores the records "
    "through Mongoose models. Socket.IO pushes realtime update events to the "
    "dashboards, while file uploads and email delivery support verification, "
    "payment proofs, and account setup."
)

doc.add_heading("3.2 Technology Stack", level=2)
add_table(
    ["Layer", "Technology", "Purpose"],
    [
        ["Frontend", "React 19, Vite, React Router", "Role-based single-page application and routing."],
        ["UI and styling", "Tailwind CSS, Lucide icons", "Responsive dashboards, tables, cards, and modals."],
        ["Client data", "Axios", "REST requests with JWT authentication."],
        ["Realtime client", "Socket.IO client", "Receives data-updated events and refreshes dashboards."],
        ["QR and PDF", "html5-qrcode, jsPDF, html2canvas", "Attendance scanning and document/PDF generation."],
        ["Backend", "Node.js, Express 5", "REST API, routing, middleware, and business logic."],
        ["Database", "MongoDB, Mongoose", "Schemas, validation, indexes, and persistence."],
        ["Authentication", "JWT, bcrypt", "Session tokens and password hashing."],
        ["Uploads", "Multer", "Avatars, IDs, COR, receipts, and supporting files."],
        ["Email", "Nodemailer / Resend", "Setup links, password resets, verification, and review notices."],
        ["Realtime server", "Socket.IO", "Organization-scoped update broadcasts."],
        ["OCR and statements", "Tesseract, pdf-parse", "GCash SMS and batch statement assistance."],
    ],
    widths=[1.3, 2.2, 2.8],
    caption="Table 4. Technology stack.",
)

doc.add_heading("3.3 Application Layers", level=2)
add_table(
    ["Layer", "Responsibilities"],
    [
        ["Presentation", "Role portals, tabs, forms, tables, cards, filters, modals, confirmation dialogs, and responsive layouts."],
        ["API and routing", "Express routes, JWT protection, role authorization, organization scoping, file upload middleware, and error responses."],
        ["Business logic", "Controllers and utilities for registration, verification, documents, resolutions, dues, payments, treasury, clearance, and reporting."],
        ["Data", "Mongoose models for users, profiles, organizations, members, documents, resolutions, meetings, fees, payments, transactions, events, attendance, fines, announcements, and notifications."],
        ["Realtime", "Socket.IO rooms by organization and data-updated events that trigger list refreshes."],
        ["Integration", "Email delivery, OCR/statement parsing, QR generation, PDF generation, and local file storage."],
    ],
    widths=[1.5, 4.8],
    caption="Table 5. Application layers.",
)

doc.add_heading("3.4 Authentication and Session Flow", level=2)
add_numbered(
    [
        "A student registers with an institutional email or an approved non-institutional email plus a valid ID and COR.",
        "The system creates the user, student profile, and roster row, then generates a single-use setup token valid for 24 hours.",
        "The setup email contains a link to the account setup page. The student sets a password, and the account becomes active.",
        "Login returns a JWT. The client sends it with every protected API request.",
        "The backend validates the token, loads the user, and applies role and organization checks.",
        "The client redirects the user to the dashboard for their role. Dual-role accounts choose between the officer portal and the student portal.",
        "Forgot-password requests generate a single-use reset token valid for one hour. The response is intentionally generic to avoid revealing registered emails.",
    ]
)
add_callout(
    "Security note: Passwords are hashed, tokens are single-use, and protected API routes validate both the token and the role. "
    "Organization-scoped routes also check that the record belongs to the caller's organization.",
)

doc.add_heading("3.5 Realtime and Notification Flow", level=2)
doc.add_paragraph(
    "The backend emits a data-updated event after a record changes. The event "
    "identifies the affected resource, such as organization-documents, "
    "resolutions, fees, payments, orgmembers, events, or announcements. The "
    "frontend useRealtimeRefresh hook listens for the event, checks whether the "
    "current dashboard uses that resource, and calls its refresh function."
)
add_bullets(
    [
        "Events are scoped to the organization so one organization's updates do not refresh unrelated dashboards.",
        "The hook also refreshes on reconnect and when the tab becomes visible while disconnected.",
        "Lists that have no fixed polling interval use a 60-second fallback while the socket is disconnected.",
        "Notification badges use the same realtime events and count pending items for the current role.",
        "Manual Refresh buttons are not required for normal use because the affected lists update automatically.",
    ]
)

doc.add_heading("3.6 File Storage and Document Handling", level=2)
add_table(
    ["File type", "Handling"],
    [
        ["Student ID and COR", "Required for non-institutional registration. JPG, PNG, WEBP, or PDF, maximum 5 MB per file. Adviser-only access."],
        ["Avatar", "Profile image for the student or officer. Stored through the avatar upload middleware."],
        ["Payment receipt", "GCash receipt image attached to a payment for treasurer verification."],
        ["Supporting documents", "Optional attachments for organization plans, resolutions, and accomplishment reports."],
        ["QR images", "Generated attendance QR codes for event checkpoints."],
        ["Generated PDFs", "Accomplishment reports and clearance certificates generated in the browser."],
    ],
    widths=[1.7, 4.6],
    caption="Table 6. File handling.",
)
doc.add_paragraph(
    "Verification files are resolved from the upload directory when the adviser "
    "opens them. If a file is missing, the interface marks it as missing and "
    "asks the student to resubmit instead of showing a broken viewer."
)

# ---------------------------------------------------------------------------
# 4. User Roles and Responsibilities
# ---------------------------------------------------------------------------
doc.add_heading("4. User Roles and Responsibilities", level=1)
doc.add_heading("4.1 Role Matrix", level=2)
add_table(
    ["Role", "System name", "Scope", "Main responsibilities"],
    [
        ["Student", "student", "Own membership", "Register, verify membership, join events and meetings, pay dues, track clearance, update account."],
        ["Organization President", "org_admin", "One parent or class organization", "Lead the organization, manage roster and classes, create dues, review plans and resolutions, manage meetings."],
        ["Secretary", "secretary", "One organization", "Prepare plans, resolutions, events, attendance fines, and accomplishment reports; maintain records."],
        ["Treasurer", "treasurer", "One organization or class", "Verify payments, record cash, manage the ledger, budgets, borrowings, and financial reports."],
        ["Public Information Officer", "pio", "One organization", "Create, schedule, publish, and archive announcements."],
        ["Faculty Adviser", "adviser", "One organization", "Verify students, manage officers, approve plans, resolutions, dues, and expenses; unlock accounts."],
        ["Department Dean", "dean", "One college", "Review organization plans and resolutions for the college."],
        ["SDO Director", "director", "All organizations", "Review plans, resolutions, and reports across organizations; forward to OVPSAS."],
        ["OVPSAS Administrator", "admin", "System-wide", "Manage colleges, organizations, directors, academic periods; final approval and adoption."],
        ["Class President", "org_admin", "One class organization", "Manage the class roster and officers under the parent organization."],
        ["Class Treasurer", "treasurer", "One class organization", "Record class collections and attendance fines; view the class roster."],
    ],
    widths=[1.3, 0.9, 1.5, 2.6],
    caption="Table 7. User roles and responsibilities.",
)

doc.add_heading("4.2 Organization Types", level=2)
add_table(
    ["Type", "Description", "Typical use"],
    [
        ["Parent organization", "The main college-wide student organization. It can create suborganizations and class organizations, manage its roster, and oversee class dues and records.", "CICSSO, college student councils"],
        ["Suborganization", "A child organization under a parent. It has its own workspace record and a parent relationship.", "Specialized committees or sub-councils"],
        ["Class organization", "A class-level organization under a parent. It has a class president, class treasurer, and class roster.", "BSIT-3A class organization"],
    ],
    widths=[1.3, 3.2, 1.8],
    caption="Table 8. Organization types.",
)

doc.add_heading("4.3 Dual-Role Accounts", level=2)
doc.add_paragraph(
    "A student officer is both an organization officer and a student member. "
    "SOMIS detects this dual role and offers a portal choice at sign-in. The "
    "officer portal exposes management tools; the student portal exposes dues, "
    "events, meetings, and clearance."
)

doc.add_heading("4.4 Access Rules and Scoping", level=2)
add_bullets(
    [
        "Students are scoped to their own profile, organization, payments, events, and clearance.",
        "Organization officers are scoped to their organization and, for parent organizations, their class organizations.",
        "Advisers are scoped to the organization they advise. Deans are scoped to their college.",
        "Directors and OVPSAS administrators are global reviewers and can see all organizations.",
        "Academic-period filters apply to every dashboard. Past periods are read-only.",
        "Review actions are allowed only when the record is in the reviewer's expected status.",
    ]
)

# ---------------------------------------------------------------------------
# 5. End-to-End System Flow
# ---------------------------------------------------------------------------
doc.add_heading("5. End-to-End System Flow", level=1)
doc.add_paragraph(
    "This section follows the main records through the system. Each subsection "
    "lists the actors, the actions they perform, and the status changes that "
    "result."
)

doc.add_heading("5.1 Academic Period and Organization Setup", level=2)
add_numbered(
    [
        "The OVPSAS administrator opens Academic Period and sets the active academic year and semester.",
        "The active period becomes the default period for every dashboard. Changing it does not delete or archive old records.",
        "The administrator creates colleges and their programs, then creates parent organizations and assigns a faculty adviser.",
        "A parent organization can create class organizations and assign class officers.",
        "Organization records include the college, adviser, president, status, and e-wallet details used for payment instructions.",
    ]
)

doc.add_heading("5.2 Student Registration and Account Activation", level=2)
add_table(
    ["Email type", "Requirements", "Initial verification"],
    [
        ["Institutional (@marsu.edu.ph or @marstateu.edu.ph)", "Academic details and student information", "Verified automatically"],
        ["Non-institutional (approved Gmail or other accepted domain)", "Academic details plus valid ID and COR", "Pending adviser verification"],
    ],
    widths=[2.2, 2.4, 1.7],
    caption="Table 9. Registration paths.",
)
add_numbered(
    [
        "The student selects a college, organization, program, year level, and section.",
        "The system validates the student ID, contact number, email domain, and required documents.",
        "The student account, student profile, and roster row are created.",
        "A single-use setup link is emailed to the student.",
        "The student sets a password and is signed in.",
        "Non-institutional students remain pending until the adviser verifies their ID and COR.",
    ]
)

doc.add_heading("5.3 Student Verification and Academic Lock", level=2)
add_numbered(
    [
        "The adviser opens Student Verification and sees counts for Pending, Rejected, and Verified.",
        "The adviser opens a pending student and views the uploaded ID and COR.",
        "The adviser approves the student or rejects the submission with a reason.",
        "A rejected student can upload new documents and resubmit; the status returns to Pending.",
        "Verified students can access dues, events, meetings, clearance, and account editing.",
    ]
)
doc.add_paragraph(
    "Academic details are protected once the student has attendance, verified "
    "dues payments, or an approved dues collection targeting them. The student "
    "cannot change their program, year level, or section until an adviser or "
    "organization president uses Unlock Account. The unlock is consumed after "
    "the next successful academic change."
)

doc.add_heading("5.4 Roster and Officer Management", level=2)
add_bullets(
    [
        "The adviser manages officers and members through Manage Organization.",
        "Single-slot positions cannot be assigned twice. Business Manager and Sgt. at Arms allow multiple holders.",
        "Adding an officer promotes an existing member record instead of creating a duplicate.",
        "Officers can create accounts or send invites for members who do not yet have accounts.",
        "Deleting a member removes them from open dues collections so the roster and dues list stay aligned.",
        "The adviser can lock or unlock a student's account with a confirmation warning.",
    ]
)

doc.add_heading("5.5 Organization Plan Lifecycle", level=2)
add_figure(
    "approval_chain.png",
    "Figure 3. Approval chains for plans, reports, and resolutions.",
)
add_numbered(
    [
        "The secretary or president creates the annual Organization Plan with vision, mission, backgrounder, projects, budgets, and attachments.",
        "The plan can be saved as a draft. Drafts are private to the creator and autosave after the last edit.",
        "Submitting the plan starts the review chain: President, Adviser, Dean, Director, OVPSAS.",
        "Each reviewer approves or rejects with remarks. Rejection returns the plan to the submitter.",
        "Approval unlocks meetings and resolutions that reference the plan.",
        "After approval, the plan is locked. The organization can only add new projects; approved projects and plan details cannot be edited.",
        "An added project goes through the same review chain. The previous approved version remains active until the addition is approved.",
        "A rejected addition marks only the added project as rejected; the previously approved projects remain approved.",
    ]
)
doc.add_paragraph(
    "The plan is annual. Meetings and resolutions can only link to a project "
    "from the approved plan, so the plan is the source of truth for the "
    "organization's programs and services."
)

doc.add_heading("5.6 Meeting Lifecycle", level=2)
add_numbered(
    [
        "The president creates a meeting and selects a Program / Service from the approved plan.",
        "The president sets the title, schedule, venue, audience, and optional program, year level, and section targets.",
        "Students who match the target audience see the meeting and can join.",
        "The president or authorized officer records final attendance.",
        "The meeting can be ended early. A meeting must be held or ended before an activity resolution can reference it.",
        "Meetings update in realtime and show viewed/unread state per user.",
    ]
)

doc.add_heading("5.7 Resolution Lifecycle", level=2)
add_numbered(
    [
        "The secretary creates a resolution from a meeting that has already occurred, or creates a collection-only proposal.",
        "The secretary fills in the proposal title, category, objectives, description, dates, venue, audience, budget, fund sources, project lead, and attachments.",
        "For a collection proposal, the form suggests a per-student amount based on the approved plan budget and eligible target students.",
        "The resolution is submitted and reviewed by the President, Adviser, Dean, Director, and OVPSAS.",
        "Each reviewer signs digitally and approves or rejects with remarks.",
        "OVPSAS approval changes the status to Adopted.",
        "Only adopted resolutions can produce events or authorize dues collections.",
    ]
)
doc.add_paragraph(
    "The resolution number is assigned by the system. Rejected resolutions can "
    "be revised and resubmitted, which clears the previous review cycle."
)

doc.add_heading("5.8 Dues Collection Lifecycle", level=2)
add_figure(
    "dues_lifecycle.png",
    "Figure 4. Dues collection and payment lifecycle.",
)
add_numbered(
    [
        "The president creates a collection from an adopted resolution or from a direct dues type.",
        "The system resolves the target audience and stores a snapshot of eligible members.",
        "The expected collection is computed from the target count and amount.",
        "The adviser approves or rejects the collection. Students cannot pay before approval.",
        "An approved active collection appears in the student dues list and accepts payments.",
        "The president can extend the due date; the change requires adviser approval.",
        "The president can archive a collection to hide it from active staff lists. Students still see it and can pay.",
        "The president can close a collection. Closing stops new payments, grays out the card, and keeps every payment record for audit.",
        "Closed collections are excluded from clearance and cannot be restored or edited.",
    ]
)
add_callout(
    "Important: The permanent delete action for dues collections has been removed. Closing is the terminal action, "
    "and it preserves the Fee, Payment, Transaction, and StudentFeeArchive records.",
    fill="FEF2F2",
    border=ROSE,
)

doc.add_heading("5.9 Payment and Collection Flow", level=2)
add_table(
    ["Payment method", "Flow"],
    [
        ["GCash (student)", "Student selects an active collection, enters the 13-digit GCash reference number, uploads the receipt, and submits."],
        ["Bulk GCash", "Student pays several collections at once. The payment is stored with allocations per collection."],
        ["Bulk statement / OCR", "The treasurer uploads a GCash statement. The system assists in matching references and amounts for verification."],
        ["Cash", "The treasurer records cash received from a student for one or more collections."],
        ["Attendance fines", "The student or treasurer settles an attendance fine; the payment is recorded separately from dues."],
    ],
    widths=[1.7, 4.6],
    caption="Table 10. Payment methods.",
)
add_numbered(
    [
        "A payment starts as Pending Manual Review.",
        "The treasurer reviews the student, reference, amount, and receipt.",
        "The treasurer verifies or rejects the payment. Rejection requires a reason.",
        "Only verified payments count toward collection totals, reports, and clearance.",
        "Verified payments create the corresponding financial records used by the ledger and reports.",
    ]
)

doc.add_heading("5.10 Treasury and Financial Flow", level=2)
add_bullets(
    [
        "The treasurer records expenses with particulars, category, amount, OR/reference, funding source, receipt image, and transaction date.",
        "Expenses are saved as Pending until approved by the adviser.",
        "The ledger combines collection income, verified payments, expenses, budgets, borrowings, and repayments.",
        "Budgets come from the approved Organization Plan and show total budget, disbursements, remaining amount, and utilization.",
        "Borrowings are linked to adopted resolutions and dues collections. Repayments reduce the outstanding balance.",
        "Reports include the financial summary, dues master list, liquidation report, budget allocation report, and financial ledger.",
        "Reports can be downloaded as PDF, exported as CSV, or printed.",
    ]
)

doc.add_heading("5.11 Events and QR Attendance", level=2)
add_numbered(
    [
        "The secretary creates an event from an adopted resolution.",
        "The event inherits the title, dates, venue, category, and audience from the resolution.",
        "Attendance days and checkpoints are generated from the event dates.",
        "The secretary generates a QR code for each checkpoint. QR codes can be revoked and regenerated.",
        "Students join the event and scan the checkpoint QR codes.",
        "The secretary can also record manual attendance.",
        "Attendance data feeds the attendance rate and attendance fines.",
    ]
)

doc.add_heading("5.12 Attendance Fines", level=2)
add_table(
    ["Status", "Meaning"],
    [
        ["Unpaid", "The fine is outstanding."],
        ["Paid", "The fine has been settled and verified."],
        ["Exempted", "The student is not required to pay the fine."],
    ],
    widths=[1.3, 5.0],
    caption="Table 11. Attendance fine statuses.",
)
doc.add_paragraph(
    "Fines are generated from event attendance. They appear in the student's "
    "dues and clearance records and can be settled through cash or an online "
    "payment path. Only settled or exempted fines stop blocking clearance."
)

doc.add_heading("5.13 Clearance", level=2)
add_numbered(
    [
        "Clearance is annual and uses the selected academic year.",
        "Requirements come from dues collections marked Requires clearance and from attendance fines.",
        "A requirement is satisfied when the related payment is verified or the fine is exempted.",
        "The student sees a progress preview and the list of pending requirements.",
        "The clearance PDF unlocks only when every required clearance item is completed.",
        "Closed dues collections are excluded from clearance requirements.",
    ]
)

doc.add_heading("5.14 Accomplishment Report", level=2)
add_numbered(
    [
        "The secretary generates the semester accomplishment report from the approved plan and the events conducted.",
        "The report includes programs, activities, attendance, outcomes, and supporting details.",
        "The report follows the Adviser, Director, OVPSAS review chain.",
        "Rejection returns the report to the secretary with remarks.",
        "Approved reports can be printed or downloaded as a Folio-size PDF.",
    ]
)

doc.add_heading("5.15 Announcements", level=2)
doc.add_paragraph(
    "The Public Information Officer creates announcements with Draft, Scheduled, "
    "Published, and Archived states. Published announcements appear to members. "
    "Scheduled announcements publish at their configured time."
)

doc.add_heading("5.16 Notifications and Realtime Updates", level=2)
add_bullets(
    [
        "Notification badges show pending work for the current role, such as resolutions to review, dues to approve, or verification requests.",
        "Realtime events update the affected lists without a page reload.",
        "The socket reconnects automatically. On reconnect, or when the tab becomes visible while disconnected, the dashboard refreshes.",
        "Lists with no fixed interval use a 60-second fallback while the socket is disconnected.",
    ]
)

# ---------------------------------------------------------------------------
# 6. Dashboard Functions
# ---------------------------------------------------------------------------
doc.add_heading("6. Dashboard Functions", level=1)
doc.add_paragraph(
    "This section lists every implemented dashboard and the function of each "
    "tab. Access depends on the role, the organization, and the active academic "
    "period."
)

dashboard_sections = [
    (
        "6.1 Student Portal",
        "Route: /student-dashboard",
        [
            ["Overview", "Summary of memberships, events, fees, and clearance.", "Cards, verification status, upcoming activities, and quick links."],
            ["My Organization", "Organization profile and officers.", "View organization details, adviser, officers, and membership status."],
            ["Events & Activities", "Events from adopted resolutions.", "View events, join, scan attendance QR, and see attendance history."],
            ["Meetings", "Meetings targeted to the student.", "View schedule, join or withdraw RSVP, and see viewed status."],
            ["Organization Fees", "Dues and payment submission.", "View active, archived, and closed collections; pay by GCash; view payment status and history."],
            ["Digital Clearance", "Annual clearance requirements.", "View progress, pending requirements, and download the PDF when cleared."],
            ["Account", "Personal and academic details.", "Update name, email, contact, avatar, program, year level, and section; see academic lock warnings."],
        ],
    ),
    (
        "6.2 Organization President Portal",
        "Route: /org-dashboard (parent) or /class-dashboard (class)",
        [
            ["Overview", "Organization summary and standing.", "Member counts, dues progress, pending reviews, upcoming meetings, and plan status."],
            ["Members", "Officers and regular members.", "View, add, edit, and delete members; create accounts; send invites; lock or unlock accounts."],
            ["Resolutions", "Review resolutions from the secretary.", "Approve or reject with remarks; view signatures and review history."],
            ["Dues", "Collection records.", "Create resolution-based or direct collections; manage dues types; preview targets; extend due dates; archive, restore, or close."],
            ["Manage Classes", "Class organizations under the parent.", "Create or delete classes, assign class officers, and manage class rosters."],
            ["Meetings", "Create and manage meetings.", "Select an approved plan project, set audience, record attendance, and end the meeting."],
            ["Organization Plan", "Prepare and review the annual plan.", "Create, edit, submit, review, and add projects after approval."],
            ["Annual Clearance", "Organization clearance checklist.", "View the organization's clearance status and requirements."],
        ],
    ),
    (
        "6.3 Secretary Portal",
        "Route: /org-secretary",
        [
            ["Overview", "Organization activity summary.", "Member count, resolution counts, attendance rate, and recent activity."],
            ["Resolutions", "Create, submit, and track resolutions.", "Create activity or collection proposals, attach files, save drafts, submit, and resubmit rejected records."],
            ["Organization Plan", "Create the annual plan.", "Draft, autosave, submit, view review history, and add projects after approval."],
            ["Accomplishment Report", "Generate the semester report.", "Build the report from the plan and events, submit for review, and download the PDF."],
            ["Events", "Create events from adopted resolutions.", "Configure attendance days and checkpoints, generate QR codes, and record manual attendance."],
            ["Attendance Fines", "Manage event fines.", "Generate, review, settle, or exempt attendance fines."],
            ["Meetings", "View meetings.", "View schedules, attendance, and meeting status."],
            ["Executive Roster", "Read-only roster.", "View officers and members for reference."],
        ],
    ),
    (
        "6.4 Treasurer Portal",
        "Route: /org-treasurer",
        [
            ["Overview", "Collections, expenses, and available funds.", "Summary cards and recent financial activity."],
            ["Financial Ledger", "Disbursement records.", "Record expenses with OR/reference, funding source, and receipt; view pending and approved transactions."],
            ["Dues Collection", "Collections and balances.", "View collection progress, record cash payments, and manage the master list."],
            ["Payment Verification", "Verify student payments.", "Review GCash references and receipts; verify or reject with a reason; handle bulk and OCR-assisted statements."],
            ["Reports", "Financial reports.", "Generate financial summary, dues master list, liquidation, budget allocation, and ledger reports; export PDF or CSV."],
            ["Budget Allocations", "Approved plan budget.", "View total budget, disbursements, remaining amount, utilization, borrowings, and repayments."],
            ["Meetings", "View meetings.", "View meeting schedules and attendance."],
        ],
    ),
    (
        "6.5 Public Information Officer Portal",
        "Route: /org-pio",
        [
            ["Overview", "Announcement summary.", "Published, scheduled, draft, and archived counts."],
            ["Announcement Library", "Create and manage announcements.", "Write, schedule, publish, edit, and archive announcements."],
            ["Meetings", "View meetings.", "View the organization's meeting schedule."],
        ],
    ),
    (
        "6.6 Faculty Adviser and Department Dean Portal",
        "Routes: /adviser-dashboard and /dean-dashboard",
        [
            ["Overview", "Pending and forwarded items.", "Resolution, plan, dues, and expense counts."],
            ["Resolution Review", "Approve or reject resolutions.", "Review the proposal, sign digitally, approve, or reject with remarks."],
            ["Manage Organization", "Roster and officers (adviser only).", "Add or edit officers, manage members, create accounts, and unlock student accounts."],
            ["Student Verification", "Verify non-institutional students (adviser only).", "View ID and COR, approve, reject with a reason, and monitor resubmissions."],
            ["Dues Approval", "Approve or reject collections (adviser only).", "Review targets, amount, due date, and clearance flag; approve or reject."],
            ["Expense Approval", "Approve or reject disbursements (adviser only).", "Review the expense, receipt, and funding source."],
            ["Meetings", "View meetings.", "View schedules and attendance."],
            ["Accomplishment Report", "Review reports (adviser only).", "Approve or reject the semester report."],
            ["Organization Plan", "Review the annual plan.", "Review vision, mission, projects, and budgets; approve or reject."],
        ],
    ),
    (
        "6.7 SDO Director Portal",
        "Route: /director-dashboard",
        [
            ["Overview", "Pending and forwarded resolutions.", "All-organization summary with the active academic period."],
            ["Resolution Review", "Review resolutions from the dean.", "Approve or reject with remarks and forward to OVPSAS."],
            ["Documents", "Review plans and reports.", "Switch between Organization Plan and Annual Report, filter by period, and approve or reject."],
            ["Academic period selector", "Control the review period.", "View current and past periods; past periods are read-only."],
        ],
    ),
    (
        "6.8 OVPSAS Administrator Portal",
        "Route: /admin-dashboard",
        [
            ["Overview", "System-wide summary.", "Recognized organizations, advisers, and pending final reviews."],
            ["Organizations", "Create and manage organizations.", "Create parent organizations, assign advisers, update details, activate or deactivate, and delete."],
            ["Colleges", "Manage colleges and programs.", "Create colleges, add programs, and maintain the program catalog."],
            ["Accomplishment Reports", "Final review of reports.", "Approve or reject submitted accomplishment reports."],
            ["Organization Plans", "Final review of plans.", "Approve or reject organization plans."],
            ["Resolutions", "Final review and adoption.", "Approve or reject resolutions; approval adopts the resolution."],
            ["Directors", "Manage director accounts.", "Create, update, and remove SDO director accounts."],
            ["Academic Period", "Set the active period.", "Choose the academic year and semester used by every dashboard."],
        ],
    ),
    (
        "6.9 Class President Portal",
        "Route: /class-dashboard",
        [
            ["Overview", "Class organization summary.", "Class membership and officer summary."],
            ["Class Roster", "Class members.", "View the class roster linked to the parent organization."],
            ["Class Officers", "Class officers.", "View and manage class officer assignments."],
        ],
    ),
    (
        "6.10 Class Treasurer Portal",
        "Route: /class-treasurer-dashboard",
        [
            ["Overview", "Class collection summary.", "Class collection totals and recent payments."],
            ["Collections", "Class-level dues.", "Record class payments and view collection progress."],
            ["Class Roster", "Class members.", "View the class roster for collection reference."],
            ["Attendance Fines", "Class fines.", "View and settle class attendance fines."],
        ],
    ),
    (
        "6.11 Suborganization Portal",
        "Route: /suborg-dashboard",
        [
            ["Overview", "Suborganization identity.", "Shows organization type, parent organization, and recognition status."],
            ["Workspace modules", "Reserved modules.", "Overview, officers and members, resolutions, and organization documents."],
        ],
    ),
]

for title_text, route_text, rows in dashboard_sections:
    doc.add_heading(title_text, level=2)
    doc.add_paragraph(route_text)
    add_table(
        ["Tab", "Purpose", "Key functions"],
        rows,
        widths=[1.3, 1.9, 3.1],
        caption=f"{title_text.split(' ', 1)[1]} dashboard functions.",
    )

doc.add_heading("6.12 Cross-Dashboard Shared Components", level=2)
add_table(
    ["Component", "Function"],
    [
        ["Academic period selector", "Switches the dashboard between current, closed, and archived periods. Past periods are read-only."],
        ["Status tabs", "Filters records by status, such as Pending, Approved, Rejected, Adopted, or Archived."],
        ["Realtime refresh", "Updates lists automatically when related records change."],
        ["Notification badges", "Shows the number of items waiting for the current role."],
        ["Confirmation dialogs", "Warn before destructive or irreversible actions such as closing a collection or unlocking an account."],
        ["Search and filters", "Find records by name, status, college, organization, or period."],
        ["Empty and loading states", "Explain when no records exist or when data is still loading."],
        ["PDF and CSV exports", "Download reports, accomplishment reports, clearance, and ledger data."],
        ["Mobile tab bar", "Provides navigation on smaller screens."],
    ],
    widths=[1.8, 4.5],
    caption="Table 24. Shared dashboard components.",
)

# ---------------------------------------------------------------------------
# 7. Core Modules and Business Rules
# ---------------------------------------------------------------------------
doc.add_heading("7. Core Modules and Business Rules", level=1)
doc.add_paragraph(
    "This section explains the rules that the system enforces. The interface "
    "hides invalid actions, and the API rejects them even if a request is sent "
    "directly."
)

doc.add_heading("7.1 Organizations and Membership", level=2)
add_bullets(
    [
        "A parent organization can create suborganizations and class organizations.",
        "A class organization belongs to a parent organization and has its own president, treasurer, and roster.",
        "The adviser manages the officer roster. Single-slot positions cannot be assigned twice.",
        "Adding an officer promotes an existing member instead of creating a duplicate.",
        "Deleting a member removes the email from open dues collection targets.",
        "The official roster is synchronized when a student updates their name, email, avatar, or academic details.",
    ]
)

doc.add_heading("7.2 Student Verification and Account Lock", level=2)
add_bullets(
    [
        "Institutional emails are verified automatically. Non-institutional emails require an ID and COR.",
        "Pending and rejected students can only access Overview and My Organization.",
        "Rejection requires a reason. Resubmission returns the status to Pending.",
        "Academic details lock after attendance, verified dues payments, or an approved dues collection targeting the student.",
        "Only an adviser or organization president can unlock the account. The unlock is consumed after the next successful academic change.",
        "The account page shows a warning explaining the lock and who can unlock it.",
    ]
)

doc.add_heading("7.3 Organization Plans and Annual Reports", level=2)
add_bullets(
    [
        "An organization can have one plan per academic year.",
        "Drafts are private to the creator.",
        "The plan must include vision, mission, and at least one project.",
        "The plan review chain is President, Adviser, Dean, Director, OVPSAS.",
        "The annual report review chain is Adviser, Director, OVPSAS.",
        "Meetings and resolutions can only link to an approved plan project.",
        "After approval, plan details and approved projects are locked. Only new projects can be added.",
        "An added project goes through review. The previous approved version stays active until the addition is approved.",
        "A rejected addition marks only the added batch as rejected; previous projects remain approved.",
        "The plan keeps the original project identifiers so meetings, resolutions, and reports keep their links.",
    ]
)

doc.add_heading("7.4 Resolutions and Electronic Signatures", level=2)
add_bullets(
    [
        "Resolutions can be activity proposals or collection-only proposals.",
        "Activity resolutions require a meeting that has already been held.",
        "The system assigns the resolution number.",
        "The review chain is President, Adviser, Dean, Director, OVPSAS.",
        "Each reviewer signs digitally using their registered name.",
        "Rejection requires remarks. Resubmission clears the previous review cycle.",
        "Only adopted resolutions can produce events or authorize dues collections.",
        "Adoption can create linked borrowings from the resolution's funding plan.",
    ]
)

doc.add_heading("7.5 Meetings and Audience Targeting", level=2)
add_bullets(
    [
        "Meetings can target All Members, Org Officers, or a specific program.",
        "Year level and section can narrow the audience.",
        "Students see only meetings that match their audience, program, year level, and section.",
        "Students can join or withdraw their RSVP.",
        "Attendance is recorded separately from RSVP.",
        "A meeting must be held or ended before an activity resolution can reference it.",
    ]
)

doc.add_heading("7.6 Dues Collections and Target Snapshots", level=2)
add_bullets(
    [
        "Collections can come from an adopted resolution or a direct dues type.",
        "The target audience is resolved at creation time and stored as a snapshot.",
        "The expected collection is the target count multiplied by the amount.",
        "The adviser must approve the collection before students can pay.",
        "A direct dues type can fund only one collection per academic year.",
        "A collection cannot be edited after the adviser approves it.",
        "A due-date change requires adviser approval.",
        "Archiving hides the collection from active staff lists but not from students.",
        "Closing stops new payments and grays out the card, but keeps every payment and audit record.",
        "Closed collections are excluded from clearance and cannot be restored or edited.",
        "The permanent delete action is removed.",
    ]
)

doc.add_heading("7.7 Payments and Verification", level=2)
add_bullets(
    [
        "GCash payments require a 13-digit reference number and a receipt image.",
        "Bulk payments store allocations for each covered collection.",
        "Cash payments are recorded by the treasurer.",
        "Payments start as Pending Manual Review.",
        "The treasurer verifies or rejects with a reason.",
        "Only verified payments count toward totals and clearance.",
        "Payment proofs and transactions remain for audit.",
    ]
)

doc.add_heading("7.8 Budgets, Borrowings, and Repayments", level=2)
add_bullets(
    [
        "The approved plan is the source of the budget.",
        "Expenses are charged to a collection or borrowed funds.",
        "Borrowings are linked to adopted resolutions and dues collections.",
        "Repayments reduce the outstanding borrowing balance.",
        "Archived and closed collections cannot be used as borrowing sources.",
        "Reports show budget, disbursements, remaining amount, utilization, and borrowings.",
    ]
)

doc.add_heading("7.9 Clearance", level=2)
add_bullets(
    [
        "Clearance is annual and uses the selected academic year.",
        "Requirements come from dues marked Requires clearance and from attendance fines.",
        "Verified payments and exempted fines satisfy requirements.",
        "Closed dues collections are excluded from clearance.",
        "The PDF is disabled until every requirement is completed.",
    ]
)

doc.add_heading("7.10 Events, Attendance, and Fines", level=2)
add_bullets(
    [
        "Events are created from adopted resolutions.",
        "Each event can have multiple attendance days and four checkpoints per day.",
        "QR codes are generated per checkpoint and can be revoked.",
        "Students join and scan; the secretary can record manual attendance.",
        "Attendance fines are generated from absences.",
        "Fines can be unpaid, paid, or exempted.",
    ]
)

doc.add_heading("7.11 Announcements", level=2)
add_bullets(
    [
        "Announcements can be Draft, Scheduled, Published, or Archived.",
        "Published announcements are visible to members.",
        "Scheduled announcements publish at their configured time.",
        "Archived announcements leave the active view.",
    ]
)

doc.add_heading("7.12 Realtime, Notifications, and Audit", level=2)
add_bullets(
    [
        "Realtime events identify the affected resource and organization.",
        "Dashboards refresh only the lists that use that resource.",
        "Reconnect and visibility changes trigger a refresh.",
        "A 60-second fallback refreshes lists while the socket is disconnected.",
        "Notification badges count pending work for the current role.",
        "Review signatures, timestamps, status history, payment proofs, and closed collections remain for audit.",
    ]
)

doc.add_heading("7.13 Academic Periods and Read-Only Archives", level=2)
add_table(
    ["Label", "Meaning", "Selectable", "Write access"],
    [
        ["Current", "The active semester", "Yes", "Yes"],
        ["Closed", "An earlier semester in the current academic year", "Yes", "No, viewing only"],
        ["Archived", "A previous academic year", "Yes", "No, viewing only"],
        ["Upcoming", "A future semester or academic year", "No, grayed", "No"],
    ],
    widths=[1.1, 2.8, 1.1, 1.3],
    caption="Table 25. Academic period labels.",
)
doc.add_paragraph(
    "Changing the active period does not delete or archive records. Previous "
    "records remain available through the period selector. Closed and archived "
    "periods allow viewing, searching, filtering, printing, and exporting, but "
    "not creating, editing, approving, or recording payments."
)

# ---------------------------------------------------------------------------
# 8. Status Lifecycles
# ---------------------------------------------------------------------------
doc.add_heading("8. Status Lifecycles", level=1)
doc.add_heading("8.1 Organization Document Statuses", level=2)
add_table(
    ["Status", "Meaning"],
    [
        ["Draft", "Saved but not submitted; visible to the creator only."],
        ["Pending President Review", "Waiting for the organization president."],
        ["Pending Adviser Review", "Waiting for the faculty adviser."],
        ["Pending Dean Review", "Waiting for the department dean."],
        ["Pending Director Review", "Waiting for the SDO director."],
        ["Pending OVPSAS Review", "Waiting for final approval."],
        ["Approved", "Fully approved and locked."],
        ["Rejected", "Returned to the submitter with remarks."],
    ],
    widths=[1.8, 4.5],
    caption="Table 26. Organization document statuses.",
)

doc.add_heading("8.2 Resolution Statuses", level=2)
add_table(
    ["Status", "Meaning"],
    [
        ["Draft", "Saved but not submitted."],
        ["Submitted", "Waiting for the organization president."],
        ["Pending Adviser Review", "Waiting for the faculty adviser."],
        ["Pending Dean Review", "Waiting for the department dean."],
        ["Pending Director Review", "Waiting for the SDO director."],
        ["Pending OVPSAS Approval", "Waiting for final approval."],
        ["Adopted", "Finally approved; can produce events and dues collections."],
        ["Rejected", "Returned to the secretary with remarks."],
    ],
    widths=[1.9, 4.4],
    caption="Table 27. Resolution statuses.",
)

doc.add_heading("8.3 Dues Collection Approval and Status", level=2)
add_table(
    ["Field", "Values", "Meaning"],
    [
        ["Approval", "Pending adviser", "Waiting for adviser approval; not visible to students."],
        ["Approval", "Approved", "Visible to targeted students and open for payment while active."],
        ["Approval", "Rejected", "Returned to the president with remarks."],
        ["Status", "Active", "Open for payment."],
        ["Status", "Archived", "Due date passed or manually archived; students may still see and pay."],
        ["Status", "Closed", "No new payments; payment history kept for audit; excluded from clearance."],
    ],
    widths=[1.0, 1.5, 3.8],
    caption="Table 28. Dues collection approval and status.",
)

doc.add_heading("8.4 Payment Statuses", level=2)
add_table(
    ["Status", "Meaning"],
    [
        ["PENDING_MANUAL_REVIEW", "Waiting for the treasurer to verify the reference and receipt."],
        ["VERIFIED", "Accepted; counts toward collection totals and clearance."],
        ["REJECTED", "Rejected with a reason; the student can review and resubmit."],
    ],
    widths=[2.1, 4.2],
    caption="Table 29. Payment statuses.",
)

doc.add_heading("8.5 Student Verification Statuses", level=2)
add_table(
    ["Status", "Meaning", "Access"],
    [
        ["Verified", "Membership accepted.", "All student tabs."],
        ["Pending", "Waiting for adviser review.", "Overview and My Organization only."],
        ["Rejected", "Returned with remarks; documents can be resubmitted.", "Overview and My Organization only."],
    ],
    widths=[1.2, 2.8, 2.3],
    caption="Table 30. Student verification statuses.",
)

doc.add_heading("8.6 Attendance Fine Statuses", level=2)
add_table(
    ["Status", "Meaning"],
    [
        ["Unpaid", "The fine is outstanding."],
        ["Paid", "The fine has been settled."],
        ["Exempted", "The student is not required to pay."],
    ],
    widths=[1.3, 5.0],
    caption="Table 31. Attendance fine statuses.",
)

doc.add_heading("8.7 Transaction Statuses", level=2)
add_table(
    ["Status", "Meaning"],
    [
        ["Pending", "Recorded but not yet approved."],
        ["Approved", "Counted in the ledger and reports."],
        ["Rejected", "Returned with remarks."],
    ],
    widths=[1.3, 5.0],
    caption="Table 32. Transaction statuses.",
)

doc.add_heading("8.8 Academic Period Labels", level=2)
add_table(
    ["Label", "Meaning", "Selectable", "Write access"],
    [
        ["Current", "The active semester.", "Yes", "Yes"],
        ["Closed", "An earlier semester in the current academic year.", "Yes", "No, viewing only"],
        ["Archived", "A previous academic year.", "Yes", "No, viewing only"],
        ["Upcoming", "A future period.", "No, grayed", "No"],
    ],
    widths=[1.1, 2.8, 1.1, 1.3],
    caption="Table 33. Academic period labels.",
)

# ---------------------------------------------------------------------------
# 9. Permissions, Security, and Audit
# ---------------------------------------------------------------------------
doc.add_heading("9. Permissions, Security, and Audit", level=1)
doc.add_heading("9.1 Authentication", level=2)
add_bullets(
    [
        "Passwords are hashed with bcrypt.",
        "JWT tokens authenticate protected API requests.",
        "Setup tokens are single-use and expire after 24 hours.",
        "Password reset tokens are single-use and expire after one hour.",
        "The forgot-password response is generic to prevent email enumeration.",
    ]
)

doc.add_heading("9.2 Authorization and Organization Scoping", level=2)
add_bullets(
    [
        "Role middleware restricts each endpoint to allowed roles.",
        "Organization-scoped queries include the caller's organization.",
        "Global reviewers, directors, and OVPSAS administrators are not limited to one organization.",
        "Academic-scoped students and officers only see meetings that match their program, year level, and section.",
        "The API checks record ownership and status even when the client hides a button.",
    ]
)

doc.add_heading("9.3 Data Protection", level=2)
add_bullets(
    [
        "Verification documents are accessible only to authorized reviewers.",
        "Uploaded files are validated by type and size.",
        "The system does not expose passwords or secret tokens in API responses.",
        "Payment proofs and review remarks are visible only to authorized roles.",
    ]
)

doc.add_heading("9.4 Audit Trails", level=2)
add_bullets(
    [
        "Review decisions store the reviewer, decision, remarks, and timestamp.",
        "Resolutions store digital signatures from each reviewer.",
        "Payments store the reference, proof, verifier, and decision.",
        "Transactions store the approver and status.",
        "Closed dues collections keep all payment and archive records.",
        "Approved plans and reports are locked; changes require a new reviewed addition.",
    ]
)

doc.add_heading("9.5 File Access and Verification Documents", level=2)
doc.add_paragraph(
    "Verification files are resolved from the upload directory and streamed "
    "only after the adviser is authorized. If a file is missing, the API "
    "returns a clear message and the interface marks the document as missing."
)

doc.add_heading("9.6 Realtime Security", level=2)
doc.add_paragraph(
    "Realtime events are scoped to the organization. They carry resource names, "
    "not sensitive record contents. The client still fetches the protected data "
    "through the REST API with the user's token."
)

# ---------------------------------------------------------------------------
# 10. Non-Functional Features
# ---------------------------------------------------------------------------
doc.add_heading("10. Non-Functional Features", level=1)
doc.add_heading("10.1 Performance and Realtime Updates", level=2)
add_bullets(
    [
        "Indexed queries support organization, period, status, and email lookups.",
        "Realtime events refresh only the affected lists.",
        "Roster data is cached where safe and invalidated on writes.",
        "Large reports and PDFs are generated on demand.",
    ]
)

doc.add_heading("10.2 Reliability and Offline Fallback", level=2)
add_bullets(
    [
        "The socket reconnects automatically.",
        "Visibility changes and reconnects trigger refreshes.",
        "Lists without a polling interval use a 60-second fallback while disconnected.",
        "The REST API remains the source of truth.",
    ]
)

doc.add_heading("10.3 Usability and Responsive Design", level=2)
add_bullets(
    [
        "Each role has a dedicated dashboard.",
        "Tabs are grouped by task and status.",
        "Cards, tables, and filters adapt to smaller screens.",
        "A mobile tab bar provides navigation on small devices.",
        "Confirmation dialogs protect irreversible actions.",
    ]
)

doc.add_heading("10.4 Data Validation and Integrity", level=2)
add_table(
    ["Data", "Rule"],
    [
        ["Section", "PROGRAM-YEARLETTER, for example BSIT-1A"],
        ["Student ID number", "Exactly 7 characters"],
        ["Contact number", "Exactly 11 digits"],
        ["GCash reference", "Exactly 13 digits"],
        ["Money", "Two decimals with comma separators"],
        ["Academic year", "YYYY-YYYY with consecutive years"],
        ["Email", "Institutional or approved non-institutional domain"],
    ],
    widths=[1.8, 4.5],
    caption="Table 34. Data format rules.",
)

doc.add_heading("10.5 Reporting and Exports", level=2)
add_bullets(
    [
        "Treasurer reports can be downloaded as PDF, exported as CSV, or printed.",
        "Accomplishment reports use Folio size with page numbers.",
        "Clearance PDFs use A4 at 300 DPI and include a student copy and an organization copy.",
        "CSV exports use UTF-8 with BOM for Excel compatibility.",
    ]
)

doc.add_heading("10.6 Maintainability and Extensibility", level=2)
add_bullets(
    [
        "The backend separates routes, controllers, middleware, models, and utilities.",
        "The frontend separates pages, dashboard components, shared UI, and utilities.",
        "Status names and review chains are centralized in controller constants.",
        "Unit tests cover document review chains, dues target helpers, academic locks, and meeting notifications.",
    ]
)

doc.add_heading("10.7 Backup and Recovery Support", level=2)
add_bullets(
    [
        "The project includes scripts for transactional data backup and attendance CSV export.",
        "MongoDB stores the authoritative records.",
        "Uploaded files must be backed up together with the database.",
    ]
)

# ---------------------------------------------------------------------------
# 11. Assumptions, Limitations, and Future Work
# ---------------------------------------------------------------------------
doc.add_heading("11. Assumptions, Limitations, and Future Work", level=1)
doc.add_heading("11.1 Assumptions", level=2)
add_bullets(
    [
        "The university uses one MongoDB database for all organizations.",
        "The OVPSAS administrator maintains the college and program catalog.",
        "Organization officers have valid institutional or approved email addresses.",
        "Students have access to a browser and the internet.",
        "The academic period baseline starts at AY 2026-2027.",
    ]
)

doc.add_heading("11.2 Limitations", level=2)
add_bullets(
    [
        "Uploaded files are stored on the local filesystem, not in cloud object storage.",
        "GCash verification is manual or assisted by OCR; it is not a direct e-wallet API integration.",
        "Bulk statement matching depends on the statement format.",
        "Closed dues collections are terminal and cannot be reopened.",
        "Per-project budget utilization is not yet computed because expenses are not tagged to plan projects.",
        "The registrar bulk upload is under maintenance.",
        "The suborganization portal is a basic workspace and does not yet expose the full parent workflow.",
        "There is no offline mode; realtime updates require a connection.",
    ]
)

doc.add_heading("11.3 Future Work", level=2)
add_bullets(
    [
        "Move uploads to cloud object storage with signed URLs.",
        "Add direct e-wallet and payment gateway integration.",
        "Add a full audit log viewer for administrators.",
        "Add expense tagging to plan projects for per-project budget utilization.",
        "Complete the registrar bulk verification workflow.",
        "Expand the suborganization portal to the full organization workflow.",
        "Add mobile push notifications.",
        "Add configurable approval chains for future policy changes.",
    ]
)

# ---------------------------------------------------------------------------
# 12. Conclusion
# ---------------------------------------------------------------------------
doc.add_heading("12. Conclusion", level=1)
doc.add_paragraph(
    "SOMIS connects the records and approvals of student organizations into one "
    "role-based system. It starts with registration and verification, moves "
    "through planning, meetings, and resolutions, and ends with dues, payments, "
    "clearance, and reports. Each step has a defined actor, status, and audit "
    "trail."
)
doc.add_paragraph(
    "The dashboard design follows the same flow. Students see their membership, "
    "dues, events, meetings, and clearance. Officers prepare and manage records. "
    "Advisers, deans, directors, and OVPSAS review and approve them. Treasurers "
    "verify payments and maintain the ledger. Realtime updates keep every "
    "dashboard aligned with the latest approved record."
)

# ---------------------------------------------------------------------------
# Appendix A: Role and Dashboard Matrix
# ---------------------------------------------------------------------------
doc.add_heading("Appendix A. Role and Dashboard Matrix", level=1)
add_table(
    ["Dashboard", "Student", "President", "Secretary", "Treasurer", "PIO", "Adviser", "Dean", "Director", "OVPSAS"],
    [
        ["Student Portal", "Yes", "Dual", "Dual", "Dual", "Dual", "No", "No", "No", "No"],
        ["Organization President", "No", "Yes", "No", "No", "No", "No", "No", "No", "No"],
        ["Secretary", "No", "No", "Yes", "No", "No", "No", "No", "No", "No"],
        ["Treasurer", "No", "No", "No", "Yes", "No", "No", "No", "No", "No"],
        ["PIO", "No", "No", "No", "No", "Yes", "No", "No", "No", "No"],
        ["Adviser", "No", "No", "No", "No", "No", "Yes", "No", "No", "No"],
        ["Dean", "No", "No", "No", "No", "No", "No", "Yes", "No", "No"],
        ["Director", "No", "No", "No", "No", "No", "No", "No", "Yes", "No"],
        ["OVPSAS", "No", "No", "No", "No", "No", "No", "No", "No", "Yes"],
        ["Class President", "No", "Class only", "No", "No", "No", "No", "No", "No", "No"],
        ["Class Treasurer", "No", "No", "No", "Class only", "No", "No", "No", "No", "No"],
        ["Suborganization", "No", "Yes", "No", "No", "No", "No", "No", "No", "No"],
    ],
    widths=[1.4, 0.55, 0.6, 0.6, 0.65, 0.45, 0.55, 0.5, 0.55, 0.55],
    caption="Table 35. Role and dashboard access matrix.",
    font_size=8,
)

# ---------------------------------------------------------------------------
# Appendix B: End-to-End Scenarios
# ---------------------------------------------------------------------------
doc.add_heading("Appendix B. End-to-End Scenarios", level=1)
doc.add_heading("B.1 Student Registration to Clearance", level=2)
add_numbered(
    [
        "The student registers with an institutional or non-institutional email.",
        "A non-institutional student uploads a valid ID and COR.",
        "The adviser verifies the documents.",
        "The student joins the organization roster and sees the student dashboard.",
        "The organization plan is approved, so the student can see meetings and dues.",
        "The student pays an active dues collection through GCash.",
        "The treasurer verifies the payment.",
        "The student completes all clearance requirements and downloads the clearance PDF.",
    ]
)

doc.add_heading("B.2 Plan to Resolution to Dues to Payment", level=2)
add_numbered(
    [
        "The secretary creates the annual Organization Plan and submits it.",
        "The president, adviser, dean, director, and OVPSAS approve it.",
        "The president creates a meeting linked to an approved plan project.",
        "Students join and the meeting is held.",
        "The secretary creates an activity or collection resolution from the meeting.",
        "The resolution passes the review chain and is adopted.",
        "The president creates a dues collection from the adopted resolution.",
        "The adviser approves the collection.",
        "Students pay, the treasurer verifies, and the ledger records the income.",
    ]
)

doc.add_heading("B.3 Meeting to Attendance to Fines", level=2)
add_numbered(
    [
        "The president creates a meeting with a program, year level, and section target.",
        "Eligible students join and attend.",
        "The president records attendance and ends the meeting.",
        "The secretary creates an event from the adopted resolution.",
        "The secretary generates attendance QR codes for each checkpoint.",
        "Students scan the QR codes, and the secretary records manual attendance as needed.",
        "Absences generate attendance fines.",
        "The student settles the fine or receives an exemption.",
        "The fine status updates the student's clearance record.",
    ]
)

# ---------------------------------------------------------------------------
# Appendix C: Glossary
# ---------------------------------------------------------------------------
doc.add_heading("Appendix C. Glossary", level=1)
add_table(
    ["Term", "Meaning"],
    [
        ["AY", "Academic Year"],
        ["COR", "Certificate of Registration"],
        ["OR", "Official Receipt"],
        ["OVPSAS", "Office of the Vice President for Student Affairs and Services"],
        ["SDO", "Student Development Office"],
        ["Plan", "Annual Organization Plan"],
        ["Resolution", "Formal decision adopted through the review chain"],
        ["Adopted", "Final approved status of a resolution"],
        ["Clearance", "Annual requirement completion record"],
        ["Closed semester", "An earlier semester in the current academic year; read-only"],
        ["Archived period", "A previous academic year; read-only"],
        ["Upcoming period", "A future academic period; not selectable"],
        ["Turnout", "Attendance rate for an event or meeting"],
        ["Target snapshot", "The eligible member list stored when a dues collection is created"],
        ["Dual role", "An account that is both an officer and a student member"],
    ],
    widths=[1.4, 4.9],
    caption="Table 36. Glossary.",
)

# ---------------------------------------------------------------------------
# Appendix D: Related Documents
# ---------------------------------------------------------------------------
doc.add_heading("Appendix D. Related Documents", level=1)
add_table(
    ["Document", "Purpose"],
    [
        ["SOMIS User Manual", "Step-by-step instructions for every role and dashboard."],
        ["SOMIS Data Flow Diagram (DFD)", "Level 0 to 3 processes, data stores, and data flows."],
        ["SOMIS System Flow and Dashboard Documentation", "This document: end-to-end flow, dashboard functions, roles, statuses, and business rules."],
    ],
    widths=[2.3, 4.0],
    caption="Table 37. Related documents.",
)

# Document properties
doc.core_properties.title = "SOMIS System Flow and Dashboard Documentation"
doc.core_properties.subject = "Thesis system documentation"
doc.core_properties.author = "SOMIS Thesis Documentation"
doc.core_properties.keywords = "SOMIS, system flow, dashboard, thesis, documentation"

doc.save(OUTPUT)
print("Saved", OUTPUT)
