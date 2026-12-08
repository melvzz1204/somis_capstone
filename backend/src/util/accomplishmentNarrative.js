// Deterministic narrative builder for the generated Accomplishment Report.
// The templates only describe data already stored in SOMIS, so the same records
// always produce the same draft. The secretary can still edit every paragraph
// before submitting.

const WORD_NUMBERS = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
  "twenty",
];

const numberWord = (value) => {
  const numeric = Math.max(0, Math.trunc(Number(value || 0)));
  if (numeric <= 20) return WORD_NUMBERS[numeric];
  return String(numeric);
};

// "three (3) activities" reads better in an official narrative than a bare
// numeral, and keeps the count checkable.
const countLabel = (value, singular, plural = `${singular}s`) => {
  const numeric = Math.max(0, Math.trunc(Number(value || 0)));
  const noun = numeric === 1 ? singular : plural;
  return `${numberWord(numeric)} (${numeric}) ${noun}`;
};

const cleanText = (value) => String(value || "").replace(/\s+/g, " ").trim();

const sentence = (value) => {
  const text = cleanText(value);
  if (!text) return "";
  return /[.!?]$/.test(text) ? text : `${text}.`;
};

const formatList = (items = []) => {
  const values = items.map(cleanText).filter(Boolean);
  if (values.length === 0) return "";
  if (values.length === 1) return values[0];
  if (values.length === 2) return `${values[0]} and ${values[1]}`;
  return `${values.slice(0, -1).join(", ")}, and ${values[values.length - 1]}`;
};

const formatLongDate = (value) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-PH", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
};

const formatPesoPlain = (value) =>
  Number(value || 0).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const buildIntroduction = ({
  organization,
  period,
  stats = {},
  plan = null,
}) => {
  const orgName =
    cleanText(organization?.acronym) ||
    cleanText(organization?.name) ||
    "The organization";
  const academicYear = cleanText(period?.academicYear) || "the current";
  const semester = cleanText(period?.semester) || "current semester";

  const parts = [
    `This Accomplishment Report presents the programs, services, and activities implemented by ${orgName} for the ${semester} of Academic Year ${academicYear}.`,
  ];

  if (plan) {
    parts.push(
      `The organization worked from its approved Organization Plan, covering ${countLabel(stats.programs, "program or service", "programs and services")} and ${countLabel(stats.projects, "project")}.`,
    );
  } else {
    parts.push(
      "No approved Organization Plan was on record for this period, so the report summarizes the activities, meetings, and resolutions recorded in SOMIS.",
    );
  }

  parts.push(
    `During the period, the organization carried out ${countLabel(stats.activities, "activity", "activities")}, convened ${countLabel(stats.meetings, "meeting")}, and adopted ${countLabel(stats.resolutions, "resolution")}.`,
  );

  return parts.join(" ");
};

const buildProjectParagraph = ({ project, activities = [], meetings = [] }) => {
  const programService =
    cleanText(project.programService) || "Unassigned program or service";
  const title = cleanText(String(project.title || "").split("\n")[0]);
  const heading = title ? `${programService}: ${title}` : programService;

  const parts = [];
  const objective =
    cleanText(project.objectives) ||
    cleanText(formatList(project.objectiveItems || []));
  const targetGroup =
    cleanText(project.targetGroup) ||
    cleanText(formatList(project.targetGroups || []));
  const activitiesPlanned =
    cleanText(project.activities) ||
    cleanText(formatList(project.activityItems || []));

  parts.push(
    `Under the ${programService} program, the organization implemented ${title || "its planned project"}.`,
  );
  if (objective) parts.push(`The project aimed to ${sentence(objective)}`);
  if (targetGroup) parts.push(`It was intended for ${sentence(targetGroup)}`);
  if (activitiesPlanned) {
    parts.push(`Planned activities included ${sentence(activitiesPlanned)}`);
  }

  if (activities.length || meetings.length) {
    const executed = [];
    if (activities.length) {
      executed.push(countLabel(activities.length, "activity", "activities"));
    }
    if (meetings.length) {
      executed.push(countLabel(meetings.length, "meeting"));
    }
    parts.push(
      `For this period, the organization completed ${formatList(executed)} under the project.`,
    );
  } else {
    parts.push(
      "No activity or meeting was recorded under this project for the period covered by this report.",
    );
  }

  if (cleanText(project.timeFrame)) {
    parts.push(`Its time frame was ${sentence(project.timeFrame)}`);
  }

  return { key: project.key, heading, paragraph: parts.join(" ") };
};

const buildActivitySentence = (activity) => {
  const title = cleanText(activity.title) || "An activity";
  const dateLabel = cleanText(activity.dateLabel);
  const venue = cleanText(activity.venue);

  const parts = [`${title} was conducted`];
  if (dateLabel) parts.push(`on ${dateLabel}`);
  if (venue) parts.push(`at ${venue}`);
  let text = `${parts.join(" ")}.`;

  const description = cleanText(activity.description);
  if (description) text += ` ${sentence(description)}`;

  const expected = Number(activity.expectedAttendees || 0);
  const present = Number(activity.presentCount || 0);
  if (present > 0 && expected > 0) {
    text += ` A total of ${present} verified participants attended against a target of ${expected}.`;
  } else if (present > 0) {
    text += ` A total of ${present} verified participants attended.`;
  } else if (expected > 0) {
    text += ` The activity targeted ${expected} participants.`;
  }

  return { key: activity.key, sentence: text };
};

const buildMeetingSentence = (meeting) => {
  const title = cleanText(meeting.title) || "A meeting";
  const dateLabel = cleanText(meeting.dateLabel);
  const venue = cleanText(meeting.venue);
  const audience = cleanText(meeting.audience);

  const parts = [`The organization convened ${title}`];
  if (dateLabel) parts.push(`on ${dateLabel}`);
  if (venue) parts.push(`at ${venue}`);
  let text = `${parts.join(" ")}.`;
  if (audience) text += ` It was called for ${audience.toLowerCase()}.`;

  const invited = Number(meeting.invitedCount || 0);
  const present = Number(meeting.presentCount || 0);
  if (present > 0 && invited > 0) {
    text += ` Attendance recorded ${present} present out of ${invited} participants.`;
  } else if (present > 0) {
    text += ` Attendance recorded ${present} present participants.`;
  }

  return { key: meeting.key, sentence: text };
};

const buildResolutionSentence = (resolution) => {
  const number = cleanText(resolution.number);
  const title = cleanText(resolution.title);
  const dateLabel = cleanText(resolution.dateLabel);
  const subject = cleanText(resolution.subject);

  let text = number
    ? `Resolution No. ${number}`
    : "A resolution";
  if (title) text += `, titled "${title}",`;
  text += " was adopted";
  if (dateLabel) text += ` on ${dateLabel}`;
  text += ".";
  if (subject) text += ` ${sentence(subject)}`;

  return { key: resolution.key, sentence: text };
};

const buildHighlights = ({ stats = {}, financials = null }) => {
  const bullets = [];

  if (stats.projects > 0) {
    bullets.push(
      `${countLabel(stats.projects, "project")} implemented under ${countLabel(stats.programs, "program or service", "programs and services")}`,
    );
  }
  if (stats.activities > 0) {
    bullets.push(countLabel(stats.activities, "activity", "activities"));
  }
  if (stats.participants > 0) {
    bullets.push(
      `${stats.participants.toLocaleString("en-PH")} verified participant attendances`,
    );
  }
  if (stats.meetings > 0) {
    bullets.push(countLabel(stats.meetings, "meeting"));
  }
  if (stats.resolutions > 0) {
    bullets.push(countLabel(stats.resolutions, "resolution"));
  }

  if (financials && Number(financials.totalCollected || 0) > 0) {
    bullets.push(
      `PHP ${formatPesoPlain(financials.totalCollected)} in collections and PHP ${formatPesoPlain(financials.totalDisbursed)} in approved disbursements`,
    );
  }

  if (bullets.length === 0) {
    return "No activities, meetings, resolutions, or financial records were recorded for this period.";
  }

  return `Key accomplishments for the period include ${formatList(bullets)}.`;
};

const buildConclusion = ({ organization, period, stats = {} }) => {
  const orgName =
    cleanText(organization?.acronym) ||
    cleanText(organization?.name) ||
    "The organization";
  const semester = cleanText(period?.semester) || "the semester";
  const academicYear = cleanText(period?.academicYear) || "";

  if (
    Number(stats.activities || 0) === 0 &&
    Number(stats.meetings || 0) === 0 &&
    Number(stats.resolutions || 0) === 0
  ) {
    return `${orgName} has no recorded activities, meetings, or resolutions for the ${semester} of Academic Year ${academicYear}. This report reflects the records available in SOMIS as of its generation date.`;
  }

  return `${orgName} carried out the activities summarized in this report for the ${semester} of Academic Year ${academicYear}. The details presented here are drawn from the organization's approved plan, activity and meeting records, adopted resolutions, and financial entries in SOMIS.`;
};

const buildAccomplishmentNarrative = ({
  organization,
  period,
  plan,
  projects = [],
  activities = [],
  meetings = [],
  resolutions = [],
  financials = null,
  stats = {},
}) => {
  const activitiesByProject = new Map();
  activities.forEach((activity) => {
    if (!activity.projectKey) return;
    const bucket = activitiesByProject.get(activity.projectKey) || [];
    bucket.push(activity);
    activitiesByProject.set(activity.projectKey, bucket);
  });

  const meetingsByProject = new Map();
  meetings.forEach((meeting) => {
    if (!meeting.projectKey) return;
    const bucket = meetingsByProject.get(meeting.projectKey) || [];
    bucket.push(meeting);
    meetingsByProject.set(meeting.projectKey, bucket);
  });

  return {
    introduction: buildIntroduction({ organization, period, stats, plan }),
    programs: projects.map((project) =>
      buildProjectParagraph({
        project,
        activities: activitiesByProject.get(project.key) || [],
        meetings: meetingsByProject.get(project.key) || [],
      }),
    ),
    activities: activities.map(buildActivitySentence),
    meetings: meetings.map(buildMeetingSentence),
    resolutions: resolutions.map(buildResolutionSentence),
    highlights: buildHighlights({ stats, financials }),
    conclusion: buildConclusion({ organization, period, stats }),
  };
};

module.exports = {
  numberWord,
  countLabel,
  formatList,
  formatLongDate,
  formatPesoPlain,
  buildAccomplishmentNarrative,
  buildIntroduction,
  buildProjectParagraph,
  buildActivitySentence,
  buildMeetingSentence,
  buildResolutionSentence,
  buildHighlights,
  buildConclusion,
};
