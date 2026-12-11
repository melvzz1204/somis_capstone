from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ASSET_DIR = Path(__file__).resolve().parent / "assets"
ASSET_DIR.mkdir(parents=True, exist_ok=True)

FONT_DIR = Path("C:/Windows/Fonts")
MAROON = "#4A0E17"
GOLD = "#D4AF37"
CREAM = "#FFF8E1"
SLATE = "#334155"
LIGHT = "#F1F5F9"
GREEN = "#047857"
BLUE = "#1D4ED8"
ROSE = "#BE123C"
WHITE = "#FFFFFF"
BORDER = "#CBD5E1"


def font(size, bold=False):
    name = "arialbd.ttf" if bold else "arial.ttf"
    path = FONT_DIR / name
    if path.exists():
        return ImageFont.truetype(str(path), size)
    return ImageFont.load_default()


def wrap(draw, text, fnt, max_width):
    words = str(text).split()
    lines = []
    current = ""
    for word in words:
        candidate = f"{current} {word}".strip()
        width = draw.textbbox((0, 0), candidate, font=fnt)[2]
        if width <= max_width or not current:
            current = candidate
        else:
            lines.append(current)
            current = word
    if current:
        lines.append(current)
    return lines


def draw_centered_text(draw, box, lines, fnt, fill, line_gap=6, top=None):
    x1, y1, x2, y2 = box
    heights = []
    for line in lines:
        bbox = draw.textbbox((0, 0), line, font=fnt)
        heights.append(bbox[3] - bbox[1])
    total = sum(heights) + line_gap * max(0, len(lines) - 1)
    start_y = top if top is not None else y1 + (y2 - y1 - total) / 2
    y = start_y
    for line, height in zip(lines, heights):
        bbox = draw.textbbox((0, 0), line, font=fnt)
        width = bbox[2] - bbox[0]
        draw.text((x1 + (x2 - x1 - width) / 2, y), line, font=fnt, fill=fill)
        y += height + line_gap
    return y


def rounded_box(draw, x, y, w, h, fill, outline=MAROON, radius=22, width=3):
    draw.rounded_rectangle(
        [x, y, x + w, y + h],
        radius=radius,
        fill=fill,
        outline=outline,
        width=width,
    )


def arrow(draw, start, end, color=MAROON, width=5):
    draw.line([start, end], fill=color, width=width)
    x1, y1 = start
    x2, y2 = end
    if abs(x2 - x1) >= abs(y2 - y1):
        direction = 1 if x2 >= x1 else -1
        points = [(x2, y2), (x2 - 14 * direction, y2 - 8), (x2 - 14 * direction, y2 + 8)]
    else:
        direction = 1 if y2 >= y1 else -1
        points = [(x2, y2), (x2 - 8, y2 - 14 * direction), (x2 + 8, y2 - 14 * direction)]
    draw.polygon(points, fill=color)


def elbow_arrow(draw, points, color=GOLD, width=5):
    draw.line(points, fill=color, width=width, joint="curve")
    (x1, y1), (x2, y2) = points[-2], points[-1]
    if abs(x2 - x1) >= abs(y2 - y1):
        direction = 1 if x2 >= x1 else -1
        head = [(x2, y2), (x2 - 14 * direction, y2 - 8), (x2 - 14 * direction, y2 + 8)]
    else:
        direction = 1 if y2 >= y1 else -1
        head = [(x2, y2), (x2 - 8, y2 - 14 * direction), (x2 + 8, y2 - 14 * direction)]
    draw.polygon(head, fill=color)


def title(draw, text, subtitle=""):
    fnt = font(42, bold=True)
    draw.text((60, 35), text, font=fnt, fill=MAROON)
    if subtitle:
        draw.text((62, 92), subtitle, font=font(20), fill=SLATE)


def footer(draw, text, width, height):
    draw.text((60, height - 55), text, font=font(17), fill="#64748B")


def diagram_system_flow():
    width, height = 1980, 640
    img = Image.new("RGB", (width, height), WHITE)
    draw = ImageDraw.Draw(img)
    title(
        draw,
        "SOMIS End-to-End System Flow",
        "From student registration to clearance and reporting",
    )

    steps = [
        ("1. Register", "Student account, organization, and academic details"),
        ("2. Verify", "Adviser checks ID and COR for non-institutional accounts"),
        ("3. Join", "Official roster, officers, and organization assignments"),
        ("4. Plan", "Annual Organization Plan and approval chain"),
        ("5. Meet", "Meetings, RSVP, attendance, and plan-linked projects"),
        ("6. Resolve", "Activity or collection resolutions and adoption chain"),
        ("7. Collect", "Dues approval, payments, treasury, and audit"),
        ("8. Clear", "Clearance, accomplishment reports, and analytics"),
    ]
    box_w, box_h, gap = 214, 180, 20
    start_x = 45
    y = 210
    colors = [CREAM, "#F8FAFC", CREAM, "#F8FAFC", CREAM, "#F8FAFC", CREAM, "#F8FAFC"]
    centers = []
    for index, (heading, detail) in enumerate(steps):
        x = start_x + index * (box_w + gap)
        rounded_box(draw, x, y, box_w, box_h, colors[index])
        box = (x + 14, y + 16, x + box_w - 14, y + box_h - 16)
        heading_lines = wrap(draw, heading, font(21, bold=True), box_w - 28)
        detail_lines = wrap(draw, detail, font(15), box_w - 28)
        draw_centered_text(
            draw, (box[0], box[1], box[2], box[1] + 50), heading_lines, font(21, bold=True), MAROON
        )
        draw_centered_text(
            draw,
            (box[0], box[1] + 60, box[2], box[3]),
            detail_lines,
            font(15),
            SLATE,
            line_gap=5,
            top=box[1] + 68,
        )
        centers.append((x, x + box_w))
        if index < len(steps) - 1:
            arrow(draw, (x + box_w + 3, y + box_h / 2), (x + box_w + gap - 4, y + box_h / 2))

    # Under each stage, note the main guardrail.
    notes = [
        "Setup link",
        "Adviser queue",
        "Roster sync",
        "Review chain",
        "Attendance",
        "E-signatures",
        "Verified only",
        "Annual view",
    ]
    for index, note in enumerate(notes):
        x = start_x + index * (box_w + gap)
        draw.text(
            (x + box_w / 2, y + box_h + 18),
            note,
            font=font(15, bold=True),
            fill=GOLD,
            anchor="ma",
        )

    footer(
        draw,
        "Every stage is scoped to the active academic period and updates dashboards through realtime events.",
        width,
        height,
    )
    img.save(ASSET_DIR / "system_flow.png")


def diagram_approval_chain():
    width, height = 1980, 620
    img = Image.new("RGB", (width, height), WHITE)
    draw = ImageDraw.Draw(img)
    title(
        draw,
        "Approval and Review Chain",
        "The same card moves through each reviewer until it is approved, adopted, or rejected",
    )

    stages = [
        ("Organization\nPresident", "Pending President\nReview", "Plan preparation and first review"),
        ("Faculty\nAdviser", "Pending Adviser\nReview", "Membership, plan, dues, expenses"),
        ("Department\nDean", "Pending Dean\nReview", "College-level review"),
        ("SDO\nDirector", "Pending Director\nReview", "University-wide review"),
        ("OVPSAS", "Pending OVPSAS\nReview", "Final approval or adoption"),
    ]
    box_w, box_h, gap = 330, 190, 38
    start_x = 80
    y = 200
    for index, (heading, status, detail) in enumerate(stages):
        x = start_x + index * (box_w + gap)
        fill = CREAM if index < 4 else "#F0FDF4"
        outline = MAROON if index < 4 else GREEN
        rounded_box(draw, x, y, box_w, box_h, fill, outline)
        draw_centered_text(
            draw,
            (x + 16, y + 14, x + box_w - 16, y + 74),
            heading.split("\n"),
            font(23, bold=True),
            MAROON if index < 4 else GREEN,
            line_gap=2,
        )
        draw_centered_text(
            draw,
            (x + 16, y + 84, x + box_w - 16, y + 128),
            status.split("\n"),
            font(16, bold=True),
            SLATE,
            line_gap=2,
        )
        draw_centered_text(
            draw,
            (x + 18, y + 138, x + box_w - 18, y + box_h - 12),
            wrap(draw, detail, font(14), box_w - 36),
            font(14),
            "#475569",
        )
        if index < len(stages) - 1:
            arrow(
                draw,
                (x + box_w + 4, y + box_h / 2),
                (x + box_w + gap - 5, y + box_h / 2),
            )

    draw.text(
        (80, 440),
        "Organization Plan:  President  >  Adviser  >  Dean  >  Director  >  OVPSAS",
        font=font(19, bold=True),
        fill=MAROON,
    )
    draw.text(
        (80, 478),
        "Accomplishment Report:  Adviser  >  Director  >  OVPSAS",
        font=font(19, bold=True),
        fill=MAROON,
    )
    draw.text(
        (80, 516),
        "Resolution:  President  >  Adviser  >  Dean  >  Director  >  OVPSAS  >  Adopted",
        font=font(19, bold=True),
        fill=MAROON,
    )
    footer(
        draw,
        "Rejection returns the record to the submitter with remarks. Resubmission starts a clean review cycle.",
        width,
        height,
    )
    img.save(ASSET_DIR / "approval_chain.png")


def diagram_dues_lifecycle():
    width, height = 1980, 900
    img = Image.new("RGB", (width, height), WHITE)
    draw = ImageDraw.Draw(img)
    title(
        draw,
        "Dues Collection and Payment Lifecycle",
        "Collection setup, adviser approval, student payment, treasury, and audit retention",
    )

    top = [
        ("Collection\nCreated", "From an adopted resolution or a direct dues type"),
        ("Pending\nAdviser Approval", "Target snapshot and expected collection prepared"),
        ("Approved /\nActive", "Visible to targeted students; due date starts"),
        ("Archived", "Hidden from active staff lists; still visible to students"),
        ("Closed", "No new payments; payment history kept for audit"),
    ]
    bottom = [
        ("Student\nPayment", "GCash reference and receipt, or cash recorded by the treasurer"),
        ("Verification", "Treasurer verifies or rejects with a reason"),
        ("Verified\nPayment", "Counts toward collection totals and clearance"),
        ("Ledger", "Income, expenses, budgets, borrowings, and repayments"),
        ("Reports and\nClearance", "Financial reports, dues master list, and annual clearance"),
    ]

    box_w, box_h, gap = 330, 150, 32
    start_x = 80
    y_top = 190
    y_bottom = 520
    for row, (items, y, fill) in enumerate(
        [(top, y_top, CREAM), (bottom, y_bottom, "#EFF6FF")]
    ):
        for index, (heading, detail) in enumerate(items):
            x = start_x + index * (box_w + gap)
            outline = MAROON if row == 0 else BLUE
            rounded_box(draw, x, y, box_w, box_h, fill, outline)
            draw_centered_text(
                draw,
                (x + 14, y + 12, x + box_w - 14, y + 68),
                heading.split("\n"),
                font(20, bold=True),
                MAROON if row == 0 else BLUE,
                line_gap=2,
            )
            draw_centered_text(
                draw,
                (x + 16, y + 78, x + box_w - 16, y + box_h - 12),
                wrap(draw, detail, font(13), box_w - 32),
                font(13),
                SLATE,
            )
            if index < len(items) - 1:
                arrow(
                    draw,
                    (x + box_w + 4, y + box_h / 2),
                    (x + box_w + gap - 5, y + box_h / 2),
                    color=MAROON if row == 0 else BLUE,
                )

    # Connect Active to the student payment row with an elbow so the payment
    # entry point is clearly the first box on the bottom lane.
    active_x = start_x + 2 * (box_w + gap) + box_w / 2
    student_x = start_x + box_w / 2
    y_start = y_top + box_h + 6
    y_mid = y_top + box_h + 58
    elbow_arrow(
        draw,
        [
            (active_x, y_start),
            (active_x, y_mid),
            (student_x, y_mid),
            (student_x, y_bottom - 6),
        ],
        color=GOLD,
        width=5,
    )
    draw.text(
        (min(active_x, student_x) + 20, y_mid - 28),
        "Payment opens after adviser approval and closes when the collection is archived or closed",
        font=font(14, bold=True),
        fill="#7A610D",
    )

    draw.text(
        (80, 720),
        "Close keeps the Fee, Payment, Transaction, and StudentFeeArchive records. It never deletes payment history.",
        font=font(17, bold=True),
        fill=ROSE,
    )
    draw.text(
        (80, 754),
        "Archived and closed collections are excluded from borrowing sources. Closed collections are excluded from clearance.",
        font=font(16),
        fill=SLATE,
    )
    footer(
        draw,
        "The target snapshot is taken when the collection is created so later roster changes do not silently alter the expected amount.",
        width,
        height,
    )
    img.save(ASSET_DIR / "dues_lifecycle.png")


def diagram_architecture():
    width, height = 1980, 940
    img = Image.new("RGB", (width, height), WHITE)
    draw = ImageDraw.Draw(img)
    title(
        draw,
        "System Architecture",
        "React single-page application, Express REST API, MongoDB, Socket.IO, and supporting services",
    )

    # Client column
    client_box = (60, 190, 520, 700)
    rounded_box(draw, *[client_box[0], client_box[1], client_box[2] - client_box[0], client_box[3] - client_box[1]], CREAM)
    draw.text((90, 210), "React SPA", font=font(26, bold=True), fill=MAROON)
    draw.text((90, 246), "Role-based portals", font=font(16), fill=SLATE)
    client_items = [
        "Student portal",
        "Organization president",
        "Secretary and treasurer",
        "PIO and class portals",
        "Adviser and dean",
        "Director and OVPSAS",
    ]
    y = 290
    for item in client_items:
        rounded_box(draw, 90, y, 400, 48, WHITE, BORDER, radius=12, width=2)
        draw.text((110, y + 13), item, font=font(17, bold=True), fill=SLATE)
        y += 58

    # API column
    api_box = (620, 190, 1330, 700)
    rounded_box(draw, *[api_box[0], api_box[1], api_box[2] - api_box[0], api_box[3] - api_box[1]], "#F8FAFC", MAROON)
    draw.text((650, 210), "Express REST API + Socket.IO", font=font(26, bold=True), fill=MAROON)
    draw.text((650, 246), "Authentication, validation, workflows, and realtime events", font=font(16), fill=SLATE)
    modules = [
        "Auth and accounts",
        "Organizations and rosters",
        "Plans and reports",
        "Resolutions and meetings",
        "Dues and payments",
        "Treasury and reports",
        "Clearance and events",
        "Notifications and realtime",
    ]
    for index, module in enumerate(modules):
        col = index % 2
        row = index // 2
        x = 650 + col * 325
        y = 290 + row * 88
        rounded_box(draw, x, y, 300, 68, WHITE, BORDER, radius=12, width=2)
        draw.text((x + 14, y + 12), module, font=font(16, bold=True), fill=MAROON)
        draw.text((x + 14, y + 38), "JWT + role guards", font=font(12), fill=SLATE)

    # Database column
    db_box = (1430, 190, 1920, 760)
    rounded_box(draw, *[db_box[0], db_box[1], db_box[2] - db_box[0], db_box[3] - db_box[1]], "#F0FDF4", GREEN)
    draw.text((1460, 210), "MongoDB", font=font(26, bold=True), fill=GREEN)
    draw.text((1460, 246), "Mongoose schemas and indexes", font=font(16), fill=SLATE)
    collections = [
        "Users and profiles",
        "Organizations and members",
        "Organization documents",
        "Resolutions and meetings",
        "Fees and payments",
        "Transactions and budgets",
        "Events and attendance",
        "Announcements and notifications",
    ]
    y = 290
    for item in collections:
        rounded_box(draw, 1460, y, 420, 44, WHITE, "#BBF7D0", radius=12, width=2)
        draw.text((1480, y + 11), item, font=font(15, bold=True), fill=GREEN)
        y += 54

    # Arrows
    arrow(draw, (525, 445), (612, 445), color=MAROON, width=6)
    arrow(draw, (1338, 445), (1422, 445), color=GREEN, width=6)
    draw.text((540, 415), "HTTPS / JSON", font=font(13, bold=True), fill=MAROON)
    draw.text((1352, 415), "Mongoose", font=font(13, bold=True), fill=GREEN)

    # Supporting services
    services = [
        ("File storage", "Avatars, IDs, COR, receipts, QR images"),
        ("Email service", "Setup, reset, verification, review notices"),
        ("OCR / statement parsing", "GCash SMS and batch statement verification"),
    ]
    x = 60
    for heading, detail in services:
        rounded_box(draw, x, 795, 600, 75, CREAM, GOLD, radius=16, width=2)
        draw.text((x + 18, 808), heading, font=font(18, bold=True), fill=MAROON)
        draw.text((x + 18, 834), detail, font=font(14), fill=SLATE)
        x += 630

    footer(
        draw,
        "Realtime events invalidate the affected dashboard lists. REST remains the source of truth.",
        width,
        height,
    )
    img.save(ASSET_DIR / "architecture.png")


if __name__ == "__main__":
    diagram_system_flow()
    diagram_approval_chain()
    diagram_dues_lifecycle()
    diagram_architecture()
    print("Diagrams generated in", ASSET_DIR)
