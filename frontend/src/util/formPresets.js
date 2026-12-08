// Sample data for the "Load sample plan" button in the Organization Plan
// form. This is frontend-only test data: nothing is saved until the user
// submits the form, and the regular validation still applies.

const SAMPLE_MONTHS = {
  january: 1,
  february: 2,
  march: 3,
  april: 4,
  may: 5,
  june: 6,
  july: 7,
  august: 8,
  september: 9,
  october: 10,
  november: 11,
  december: 12,
};

const pad = (value) => String(value).padStart(2, "0");

const getAcademicYearStart = (academicYear) => {
  const match = String(academicYear || "").match(/(\d{4})/);
  return match ? Number(match[1]) : new Date().getFullYear();
};

const getAcademicYearLabel = (academicYear) => {
  const normalized = String(academicYear || "").trim();
  if (/^\d{4}-\d{4}$/.test(normalized)) return normalized;
  const startYear = getAcademicYearStart(normalized);
  return `${startYear}-${startYear + 1}`;
};

const toDateInput = (year, month, day) =>
  `${year}-${pad(month)}-${pad(day)}`;

const SAMPLE_VISION =
  "A united, service-oriented, and nationally responsive student organization that develops competent and socially aware student leaders.";
const SAMPLE_MISSION =
  "To provide relevant programs and services that promote leadership, academic excellence, cultural awareness, and community engagement among members.";
const SAMPLE_BACKGROUNDER =
  "The organization implements an annual plan that guides its programs and services for the academic year. The plan is anchored on the organization's vision, mission, and the University's thrusts, and it is reviewed by the faculty adviser, department dean, director, and OVPSAS before implementation.";

const SAMPLE_PROJECTS = [
  {
    programService: "CICSSO Week",
    title:
      "Leadership Training for Officers and Committee Heads\n\nA three-day training for officers and committee heads on leadership, strategic planning, financial management, and team building. The activity prepares the incoming set of officers for the implementation of the annual plan.",
    objectiveItems: [
      "Strengthen the leadership and organizational skills of officers and committee heads",
      "Align the plans of all committees for the current academic year",
      "Build teamwork, accountability, and camaraderie among student leaders",
    ],
    targetGroups: ["CICSSO officers", "Committee heads", "New members"],
    activityItems: [
      "Three-day leadership workshop",
      "Team-building sessions",
      "Committee planning workshop",
      "Evaluation and closing program",
    ],
    timeFrameMode: "range",
    budgetItems: [
      { description: "Venue rental", amount: "15,000.00" },
      { description: "Training materials", amount: "8,000.00" },
      { description: "Meals and snacks", amount: "30,000.00" },
      { description: "Speaker honorarium", amount: "10,000.00" },
    ],
    successIndicators: [
      "At least 90 percent of target participants attended",
      "All committees submitted an action plan",
      "Participants rated the training at least 4 out of 5",
    ],
    responsiblePersons: [
      "CICSSO President",
      "Vice President for Internal Affairs",
    ],
  },
  {
    programService: "Sports Development",
    title:
      "CICSSO Intramurals 2027\n\nA week-long sports competition that promotes physical fitness, sportsmanship, and camaraderie among students. It includes basketball, volleyball, badminton, and e-sports events.",
    objectiveItems: [
      "Promote physical fitness and a healthy lifestyle among students",
      "Develop sportsmanship and teamwork through friendly competition",
      "Strengthen relationships among year levels and colleges",
    ],
    targetGroups: [
      "All CICSSO members",
      "Student athletes",
      "Year level representatives",
    ],
    activityItems: [
      "Opening parade and torch lighting",
      "Basketball and volleyball tournaments",
      "Badminton and e-sports tournaments",
      "Awarding and closing ceremony",
    ],
    timeFrameMode: "range",
    budgetItems: [
      { description: "Venue and equipment rental", amount: "35,000.00" },
      { description: "Medals and trophies", amount: "25,000.00" },
      { description: "Sound system and lights", amount: "10,000.00" },
      { description: "Water and medical kits", amount: "8,000.00" },
      { description: "Security and maintenance", amount: "12,000.00" },
      { description: "Meals for volunteers", amount: "30,000.00" },
    ],
    successIndicators: [
      "At least eight teams participated",
      "No major injury or incident recorded",
      "The event was completed within the approved budget",
    ],
    responsiblePersons: ["CICSSO President", "Sports Committee Head"],
  },
  {
    programService: "Community Outreach",
    title:
      "Coastal Cleanup and Mangrove Planting\n\nA one-day community outreach activity in partnership with the local barangay. Members will clean the coastal area and plant mangrove seedlings to support environmental protection.",
    objectiveItems: [
      "Promote environmental awareness and social responsibility among members",
      "Support the coastal protection program of the partner community",
      "Strengthen the organization's partnership with local stakeholders",
    ],
    targetGroups: [
      "CICSSO members",
      "Barangay residents",
      "Partner environmental groups",
    ],
    activityItems: [
      "Orientation on coastal protection",
      "Coastal cleanup",
      "Mangrove planting",
      "Reflection and closing program",
    ],
    timeFrameMode: "single",
    budgetItems: [
      { description: "Transportation", amount: "12,000.00" },
      { description: "Gloves and sacks", amount: "6,000.00" },
      { description: "Mangrove seedlings", amount: "18,000.00" },
      { description: "Meals and water", amount: "7,000.00" },
      { description: "First aid supplies", amount: "2,000.00" },
    ],
    successIndicators: [
      "At least 80 participants joined",
      "At least 500 mangrove seedlings planted",
      "At least 20 sacks of coastal waste collected",
    ],
    responsiblePersons: [
      "CICSSO President",
      "Community Outreach Committee Head",
    ],
  },
];

export const buildOrganizationPlanPreset = (academicYear = "") => {
  const startYear = getAcademicYearStart(academicYear);
  const schoolYear = getAcademicYearLabel(academicYear);

  const timeFrames = [
    {
      timeFrameStart: toDateInput(startYear, SAMPLE_MONTHS.october, 5),
      timeFrameEnd: toDateInput(startYear, SAMPLE_MONTHS.october, 9),
    },
    {
      timeFrameStart: toDateInput(startYear + 1, SAMPLE_MONTHS.february, 8),
      timeFrameEnd: toDateInput(startYear + 1, SAMPLE_MONTHS.february, 12),
    },
    {
      timeFrameStart: toDateInput(startYear + 1, SAMPLE_MONTHS.march, 22),
      timeFrameEnd: "",
    },
  ];

  return {
    title: `Organizational Plan AY ${schoolYear}`,
    schoolYear,
    vision: SAMPLE_VISION,
    mission: SAMPLE_MISSION,
    backgrounder: SAMPLE_BACKGROUNDER,
    projects: SAMPLE_PROJECTS.map((project, index) => ({
      ...project,
      timeFrame: "",
      timeFrameStart: timeFrames[index].timeFrameStart,
      timeFrameEnd: timeFrames[index].timeFrameEnd,
    })),
  };
};
