import { useState, useEffect, useCallback } from "react";
import { useRealtimeRefresh } from "../util/useRealtimeRefresh";
import { useNotificationBadges } from "../util/useNotificationBadges";
import API from "../api/axios";
import LogoutButton from "../component/logoutButton";
import NavCountBadge from "../component/navCountBadge";
import CollegeCatalog from "../component/collegeCatalog";
import { confirmDialog } from "../component/confirmModal";
import {
  ActivityPlanIcon,
  AnnualReportIcon,
} from "../component/organization-main/organizationDocumentIcons";
import OrganizationDocumentWorkspace from "../component/organization-main/organizationDocumentWorkspace";
import AdminResolutionWorkspace from "../component/organization-main/adminResolutionWorkspace";
import AcademicPeriodSettings from "../component/organization-main/AcademicPeriodSettings";
import SignatoryStatusCard from "../component/organization-main/signatoryStatusText";
import {
  getEffectiveAcademicPeriod,
  formatAcademicPeriod,
} from "../util/academicPeriod";
import { useToast } from "../util/toastContext";
import MobileTabBar from "../component/mobileTabBar";

// --- SVG ICON COMPONENTS ---
const BuildingIcon = ({ className = "w-5 h-5" }) => (
  <svg
    className={className}
    fill="none"
    stroke="currentColor"
    viewBox="0 0 24 24"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5m0 0h4m-4 0V11m0 0h4m-4 0H7m4 0v10m4-10v10"
    />
  </svg>
);

const ChevronDownIcon = ({ className = "w-4 h-4", expanded = false }) => (
  <svg
    className={`${className} transition-transform duration-200 ${
      expanded ? "rotate-180" : ""
    }`}
    fill="none"
    stroke="currentColor"
    viewBox="0 0 24 24"
    aria-hidden="true"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      d="M19 9l-7 7-7-7"
    />
  </svg>
);

const OverviewIcon = ({ className = "w-5 h-5" }) => (
  <svg
    className={className}
    fill="none"
    stroke="currentColor"
    viewBox="0 0 24 24"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      d="M4 5a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1H5a1 1 0 01-1-1V5zm0 10a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1H5a1 1 0 01-1-1v-4zm10-10a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1h-4a1 1 0 01-1-1V5zm0 10a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1h-4a1 1 0 01-1-1v-4z"
    />
  </svg>
);

const FileCheckIcon = ({ className = "w-5 h-5" }) => (
  <svg
    className={className}
    fill="none"
    stroke="currentColor"
    viewBox="0 0 24 24"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
    />
  </svg>
);

const PlusIcon = ({ className = "w-4 h-4" }) => (
  <svg
    className={className}
    fill="none"
    stroke="currentColor"
    viewBox="0 0 24 24"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2.5"
      d="M12 4v16m8-8H4"
    />
  </svg>
);

const ShieldCheckIcon = ({ className = "w-5 h-5" }) => (
  <svg
    className={className}
    fill="none"
    stroke="currentColor"
    viewBox="0 0 24 24"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
    />
  </svg>
);

const GraduationCapIcon = ({ className = "w-5 h-5" }) => (
  <svg
    className={className}
    fill="none"
    stroke="currentColor"
    viewBox="0 0 24 24"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      d="M22 10L12 5 2 10l10 5 10-5z"
    />
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      d="M6 12v4.5c0 1.38 2.686 2.5 6 2.5s6-1.12 6-2.5V12"
    />
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      d="M22 10v5"
    />
  </svg>
);

const UserGroupIcon = ({ className = "w-5 h-5" }) => (
  <svg
    className={className}
    fill="none"
    stroke="currentColor"
    viewBox="0 0 24 24"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z"
    />
  </svg>
);

export default function AdminDashboard() {
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState("overview");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [organizations, setOrganizations] = useState([]);
  const [colleges, setColleges] = useState([]);
  const [editingOrg, setEditingOrg] = useState(null);
  const [expandedOrganizationIds, setExpandedOrganizationIds] = useState(
    () => new Set(),
  );
  const [academicPeriod, setAcademicPeriod] = useState(() =>
    getEffectiveAcademicPeriod(null),
  );

  // Adviser list modal state
  const [isAdviserModalOpen, setIsAdviserModalOpen] = useState(false);
  const [advisers, setAdvisers] = useState([]);
  const [isAdviserLoading, setIsAdviserLoading] = useState(false);
  const [adviserError, setAdviserError] = useState("");

  // Director management state (OVPSAS registers global directors)
  const [directors, setDirectors] = useState([]);
  const [isDirectorLoading, setIsDirectorLoading] = useState(false);
  const [isDirectorSubmitting, setIsDirectorSubmitting] = useState(false);
  const [directorForm, setDirectorForm] = useState({ name: "", email: "" });

  // New-entry notification badges for the resolution and organization
  // document tabs. Old backlog items do not keep the badge lit.
  const { counts: notificationCounts, markSeen: markNotificationsSeen } =
    useNotificationBadges();

  const selectTab = (tab) => {
    setActiveTab(tab);
    if (tab === "resolutions") markNotificationsSeen("resolutions");
    if (tab === "annual-report") markNotificationsSeen("annualReport");
    if (tab === "activity-plan") markNotificationsSeen("activityPlan");
  };

  const refreshOrganizations = useCallback(async () => {
    try {
      const [organizationsData, collegesData, periodResponse] =
        await Promise.all([
          API.get("/organizations"),
          API.get("/colleges"),
          API.get("/organizations/academic-period"),
        ]);
      const directory = (
        Array.isArray(organizationsData) ? organizationsData : []
      ).filter((org) => org.organizationType !== "class");
      setOrganizations(directory);
      setColleges(Array.isArray(collegesData) ? collegesData : []);
      setAcademicPeriod(periodResponse?.data || periodResponse);
    } catch {
      // A background refresh must not interrupt the current view.
    }
  }, []);

  useRealtimeRefresh(["organizations", "colleges"], refreshOrganizations);

  // Form state for creating or editing an organization
  const [newOrg, setNewOrg] = useState({
    name: "",
    acronym: "",
    college: "",
    organizationType: "parent",
    parentOrganization: "",
    president: "",
    adviser: "",
    email: "",
  });

  const storedUser = JSON.parse(localStorage.getItem("user") || "{}");
  const adminName = storedUser.name || "Administrator";
  const adminEmail = storedUser.email || "admin@marsu.edu.ph";

  useEffect(() => {
    let mounted = true;

    // Adviser accounts are fetched separately so a failure here never
    // blocks the rest of the dashboard data from loading.
    const fetchAdvisers = async () => {
      try {
        const data = await API.get("/organizations/advisers");
        if (!mounted) return;
        setAdvisers(Array.isArray(data) ? data : []);
      } catch (err) {
        console.error("Failed to fetch advisers:", err);
      }
    };

    const fetchDashboardData = async () => {
      try {
        const [organizationsData, collegesData, periodResponse] =
          await Promise.all([
            API.get("/organizations"),
            API.get("/colleges"),
            API.get("/organizations/academic-period"),
          ]);
        if (!mounted) return;
        // Classes are managed by their parent organization and stay out of
        // the OVPSAS directory and totals.
        const directory = (Array.isArray(organizationsData)
          ? organizationsData
          : []
        ).filter((org) => org.organizationType !== "class");
        setOrganizations(directory);
        setColleges(Array.isArray(collegesData) ? collegesData : []);
        setAcademicPeriod(periodResponse?.data || periodResponse);
      } catch (err) {
        if (!mounted) return;
        console.error("Failed to fetch admin dashboard data:", err);
      }
    };

    const fetchDirectors = async () => {
      setIsDirectorLoading(true);
      try {
        const data = await API.get("/organizations/directors");
        if (!mounted) return;
        setDirectors(Array.isArray(data) ? data : []);
      } catch (err) {
        console.error("Failed to fetch directors:", err);
      } finally {
        if (mounted) setIsDirectorLoading(false);
      }
    };

    fetchDashboardData();
    fetchAdvisers();
    fetchDirectors();
    return () => {
      mounted = false;
    };
  }, []);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setNewOrg((prev) => ({ ...prev, [name]: value }));
  };

  const resetOrgForm = () =>
    setNewOrg({
      name: "",
      acronym: "",
      college: "",
      organizationType: "parent",
      parentOrganization: "",
      president: "",
      adviser: "",
      email: "",
    });

  const openCreateModal = () => {
    setEditingOrg(null);
    resetOrgForm();
    setIsModalOpen(true);
  };

  const openEditModal = (org) => {
    setEditingOrg(org);
    setNewOrg({
      name: org.name || "",
      acronym: org.acronym || "",
      college: org.college || "",
      organizationType: org.organizationType || "parent",
      parentOrganization:
        org.parentOrganization?._id || org.parentOrganization || "",
      president: org.president || "",
      adviser: org.adviser || "",
      email: org.email || "",
    });
    setIsModalOpen(true);
  };

  const closeOrgModal = () => {
    if (!isSubmitting) {
      setIsModalOpen(false);
      setEditingOrg(null);
    }
  };

  const handleSaveOrganization = async (e) => {
    e.preventDefault();
    setIsSubmitting(true);
    const normalizedAdviser = newOrg.adviser.trim().replace(/\s+/g, " ");
    const normalizedPresident = newOrg.president.trim().replace(/\s+/g, " ");
    // Editing preserves the record's hierarchy; only new registrations are
    // always parent organizations.
    const preservedType = editingOrg
      ? editingOrg.organizationType || "parent"
      : "parent";
    const preservedParent = editingOrg
      ? editingOrg.parentOrganization?._id ||
        editingOrg.parentOrganization ||
        null
      : null;
    const payload = {
      ...newOrg,
      organizationType: preservedType,
      parentOrganization: preservedParent,
      adviser: normalizedAdviser,
      president: editingOrg ? normalizedPresident : "",
    };

    try {
      const savedOrg = editingOrg
        ? await API.put(`/organizations/${editingOrg._id}`, payload)
        : await API.post("/organizations", payload);

      setOrganizations((prev) =>
        editingOrg
          ? prev.map((org) => (org._id === editingOrg._id ? savedOrg : org))
          : [savedOrg, ...prev],
      );
      resetOrgForm();
      setEditingOrg(null);
      setIsModalOpen(false);
      showToast(
        editingOrg
          ? "Organization updated successfully!"
          : "Organization saved successfully!",
        "success",
      );
    } catch (err) {
      console.error("Save error:", err);
      showToast(err.message || "Error saving organization", "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleOrganization = async (org) => {
    const nextStatus = org.status === "Inactive" ? "Active" : "Inactive";
    const action = nextStatus === "Active" ? "activate" : "deactivate";
    const confirmed = await confirmDialog({
      title:
        nextStatus === "Active"
          ? "Activate organization?"
          : "Deactivate organization?",
      message: `Are you sure you want to ${action} ${org.name}?`,
      confirmLabel: nextStatus === "Active" ? "Activate" : "Deactivate",
      tone: "warning",
    });
    if (!confirmed) return;

    try {
      const updatedOrg = await API.patch(`/organizations/${org._id}/status`, {
        status: nextStatus,
      });
      setOrganizations((prev) =>
        prev.map((item) => (item._id === org._id ? updatedOrg : item)),
      );
      showToast(
        `Organization ${nextStatus.toLowerCase()}d successfully.`,
        "success",
      );
    } catch (err) {
      showToast(err.message || `Unable to ${action} organization.`, "error");
    }
  };

  const openAdviserModal = async () => {
    setIsAdviserModalOpen(true);
    setIsAdviserLoading(true);
    setAdviserError("");

    try {
      const data = await API.get("/organizations/advisers");
      setAdvisers(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error("Failed to fetch advisers:", err);
      setAdviserError(err.message || "Unable to load adviser accounts.");
    } finally {
      setIsAdviserLoading(false);
    }
  };

  const closeAdviserModal = () => {
    setIsAdviserModalOpen(false);
  };

  const handleDeleteOrganization = async (org) => {
    const confirmed = await confirmDialog({
      title: "Delete organization?",
      message: `Delete ${org.name}? This permanently removes its users, members, fees, payments, and resolutions.`,
      confirmLabel: "Delete",
      tone: "danger",
    });
    if (!confirmed) return;

    try {
      await API.delete(`/organizations/${org._id}`);
      setOrganizations((prev) => prev.filter((item) => item._id !== org._id));
      showToast("Organization deleted successfully.", "success");
    } catch (err) {
      showToast(err.message || "Unable to delete organization.", "error");
    }
  };

  const handleRegisterDirector = async (e) => {
    e.preventDefault();
    if (!directorForm.name.trim() || !directorForm.email.trim()) {
      showToast("Director name and email are required.", "error");
      return;
    }
    setIsDirectorSubmitting(true);
    try {
      const saved = await API.post("/organizations/directors", {
        name: directorForm.name.trim(),
        email: directorForm.email.trim(),
      });
      setDirectors((prev) => [saved, ...prev]);
      setDirectorForm({ name: "", email: "" });
      showToast(
        saved.emailStatus === "failed"
          ? "Director registered. Invite email failed. Copy the setup link below."
          : "Director registered and invite sent!",
        "success",
      );
    } catch (err) {
      showToast(err.message || "Unable to register director.", "error");
    } finally {
      setIsDirectorSubmitting(false);
    }
  };

  const handleDeleteDirector = async (director) => {
    const confirmed = await confirmDialog({
      title: "Remove director?",
      message: `Remove director ${director.name}? Their account will be deleted immediately.`,
      confirmLabel: "Remove",
      tone: "danger",
    });
    if (!confirmed) return;
    try {
      await API.delete(`/organizations/directors/${director._id}`);
      setDirectors((prev) =>
        prev.filter((item) => item._id !== director._id),
      );
      showToast("Director removed successfully.", "success");
    } catch (err) {
      showToast(err.message || "Unable to delete director.", "error");
    }
  };

  const sortedOrganizations = [...organizations].sort((left, right) => {
    const collegeCompare = String(left.college || "").localeCompare(
      String(right.college || ""),
    );
    if (collegeCompare !== 0) return collegeCompare;
    return String(left.name || "").localeCompare(String(right.name || ""));
  });

  const organizationIdOf = (org) => String(org?._id || org?.id || "");

  const toggleOrganizationExpansion = (orgId) => {
    setExpandedOrganizationIds((previous) => {
      const next = new Set(previous);
      if (next.has(orgId)) next.delete(orgId);
      else next.add(orgId);
      return next;
    });
  };

  const childrenByParentId = new Map();
  sortedOrganizations.forEach((org) => {
    const parentId = org.parentOrganization?._id || org.parentOrganization;
    if (!parentId) return;
    const key = String(parentId);
    if (!childrenByParentId.has(key)) childrenByParentId.set(key, []);
    childrenByParentId.get(key).push(org);
  });

  const organizationIds = new Set(organizations.map(organizationIdOf));
  const topLevelOrganizations = sortedOrganizations.filter((org) => {
    const parentId = org.parentOrganization?._id || org.parentOrganization;
    return !parentId || !organizationIds.has(String(parentId));
  });

  const renderOrganizationCard = (org, options = {}) => {
    const {
      childCount = 0,
      expanded = false,
      onToggle = null,
      nested = false,
    } = options;
    const isChild = Boolean(org.parentOrganization);
    const isClass = org.organizationType === "class";
    const typeLabel = isClass
      ? "CLASS"
      : isChild
        ? "SUBORGANIZATION"
        : "PARENT";

    return (
      <article
        key={org._id || org.id}
        className={`flex flex-col justify-between gap-4 rounded-2xl border p-5 transition-all hover:border-[#D4AF37]/50 ${
          nested
            ? "border-slate-200/70 bg-slate-50/60 shadow-none"
            : "border-slate-200/80 bg-white shadow-xs hover:shadow-md"
        }`}
      >
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="text-sm font-bold text-[#4A0E17]"
              title={org.name}
            >
              {org.name}
            </span>
            <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-[10px] font-extrabold tracking-wide text-slate-600">
              {typeLabel}
            </span>
            <span className="rounded-full border border-[#D4AF37]/30 bg-[#D4AF37]/15 px-2.5 py-0.5 text-[10px] font-extrabold tracking-wide text-[#7A610D]">
              {org.acronym || "ORG"}
            </span>
          </div>
          <p className="text-xs leading-relaxed text-slate-500">
            {org.college || "Unassigned College"}
          </p>
          {childCount > 0 && (
            <button
              type="button"
              onClick={onToggle}
              aria-expanded={expanded}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#4A0E17]/20 bg-[#4A0E17]/5 px-2.5 py-1 text-[10px] font-extrabold text-[#4A0E17] transition-colors hover:bg-[#4A0E17]/10 cursor-pointer"
            >
              <ChevronDownIcon
                expanded={expanded}
                className="h-3.5 w-3.5"
              />
              {expanded ? "Hide" : "Show"} {childCount}{" "}
              {childCount === 1 ? "suborganization" : "suborganizations"}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs">
          <span
            className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold ${
              org.status === "Inactive"
                ? "border-slate-200 bg-slate-100 text-slate-600"
                : "border-emerald-200 bg-emerald-50 text-emerald-800"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                org.status === "Inactive"
                  ? "bg-slate-400"
                  : "bg-emerald-500 animate-pulse"
              }`}
            />
            {org.status || "Active"}
          </span>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => openEditModal(org)}
              className="rounded-lg border border-[#4A0E17]/30 bg-white px-3 py-2 font-semibold text-[#4A0E17] transition-all hover:bg-[#4A0E17]/5 cursor-pointer"
            >
              Edit
            </button>
            <button
              type="button"
              onClick={() => handleToggleOrganization(org)}
              className="rounded-lg border border-[#4A0E17]/30 bg-white px-3 py-2 font-semibold text-[#4A0E17] transition-all hover:bg-[#4A0E17]/5 cursor-pointer"
            >
              {org.status === "Inactive" ? "Activate" : "Deactivate"}
            </button>
            <button
              type="button"
              onClick={() => handleDeleteOrganization(org)}
              className="rounded-lg border border-[#4A0E17]/30 bg-white px-3 py-2 font-semibold text-[#4A0E17] transition-all hover:bg-[#4A0E17]/5 cursor-pointer"
            >
              Delete
            </button>
          </div>
        </div>
      </article>
    );
  };

  const renderOrganizationNode = (org, depth = 0, ancestors = new Set()) => {
    const orgId = organizationIdOf(org);
    if (ancestors.has(orgId)) return null;
    const nextAncestors = new Set(ancestors);
    nextAncestors.add(orgId);
    const children = childrenByParentId.get(orgId) || [];
    const expanded = expandedOrganizationIds.has(orgId);
    return (
      <div key={orgId} className="space-y-3">
        {renderOrganizationCard(org, {
          childCount: children.length,
          expanded,
          onToggle: () => toggleOrganizationExpansion(orgId),
          nested: depth > 0,
        })}
        {expanded && children.length > 0 && (
          <div className="ml-3 space-y-3 border-l-2 border-[#D4AF37]/50 pl-3">
            {children.map((child) =>
              renderOrganizationNode(child, depth + 1, nextAncestors),
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#FAFAFC] text-slate-800 font-sans flex">
      {/* SIDEBAR */}
      <aside className="w-64 h-screen sticky top-0 self-start bg-[#4A0E17] border-r border-[#36080E] flex flex-col justify-between hidden md:flex shrink-0 p-6 text-white shadow-2xl overflow-y-auto">
        <div className="space-y-8">
          <div className="flex items-center gap-3 pb-5 border-b border-[#601520]">
            <div className="p-1.5 bg-[#D4AF37]/10 rounded-xl border border-[#D4AF37]/30 flex items-center justify-center">
              <img
                src="/logo.png"
                alt="MarSU Logo"
                className="h-8 w-8 object-contain"
              />
            </div>
            <div>
              <span className="text-xs font-black tracking-widest text-[#D4AF37] uppercase block">
                SOMIS
              </span>
              <span className="text-[10px] font-medium text-rose-200/70 tracking-wider block">
                OVPSAS Portal
              </span>
            </div>
          </div>

          <nav className="space-y-1.5 text-xs font-medium">
            <button
              onClick={() => setActiveTab("overview")}
              className={`w-full flex items-center gap-3 px-3 py-3 rounded-xl border-l-4 border-transparent transition-all text-left cursor-pointer ${
                activeTab === "overview"
                  ? "bg-[#601520] text-[#D4AF37] border-[#D4AF37] shadow-md"
                  : "text-rose-100/80 hover:bg-[#58111A] hover:text-white"
              }`}
            >
              <OverviewIcon
                className={`w-4 h-4 ${activeTab === "overview" ? "text-[#D4AF37]" : "text-rose-200/60"}`}
              />
              <span>Overview</span>
            </button>
            <button
              onClick={() => setActiveTab("organizations")}
              className={`w-full flex items-center gap-3 px-3 py-3 rounded-xl border-l-4 border-transparent transition-all text-left cursor-pointer ${
                activeTab === "organizations"
                  ? "bg-[#601520] text-[#D4AF37] border-[#D4AF37] shadow-md"
                  : "text-rose-100/80 hover:bg-[#58111A] hover:text-white"
              }`}
            >
              <BuildingIcon
                className={`w-4 h-4 ${activeTab === "organizations" ? "text-[#D4AF37]" : "text-rose-200/60"}`}
              />
              <span>Recognized Organizations</span>
            </button>
            <button
              onClick={() => setActiveTab("colleges")}
              className={`w-full flex items-center gap-3 px-3 py-3 rounded-xl border-l-4 border-transparent transition-all text-left cursor-pointer ${
                activeTab === "colleges"
                  ? "bg-[#601520] text-[#D4AF37] border-[#D4AF37] shadow-md"
                  : "text-rose-100/80 hover:bg-[#58111A] hover:text-white"
              }`}
            >
              <GraduationCapIcon
                className={`w-4 h-4 ${activeTab === "colleges" ? "text-[#D4AF37]" : "text-rose-200/60"}`}
              />
              <span>Colleges & Programs</span>
            </button>
            <button
              onClick={() => selectTab("annual-report")}
              className={`w-full flex items-center gap-3 px-3 py-3 rounded-xl border-l-4 border-transparent transition-all text-left cursor-pointer ${
                activeTab === "annual-report"
                  ? "bg-[#601520] text-[#D4AF37] border-[#D4AF37] shadow-md"
                  : "text-rose-100/80 hover:bg-[#58111A] hover:text-white"
              }`}
            >
              <AnnualReportIcon
                className={`w-4 h-4 ${activeTab === "annual-report" ? "text-[#D4AF37]" : "text-rose-200/60"}`}
              />
              <span>Accomplishment Report</span>
              <NavCountBadge count={notificationCounts.annualReport} />
            </button>
            <button
              onClick={() => selectTab("activity-plan")}
              className={`w-full flex items-center gap-3 px-3 py-3 rounded-xl border-l-4 border-transparent transition-all text-left cursor-pointer ${
                activeTab === "activity-plan"
                  ? "bg-[#601520] text-[#D4AF37] border-[#D4AF37] shadow-md"
                  : "text-rose-100/80 hover:bg-[#58111A] hover:text-white"
              }`}
            >
              <ActivityPlanIcon
                className={`w-4 h-4 ${activeTab === "activity-plan" ? "text-[#D4AF37]" : "text-rose-200/60"}`}
              />
              <span>Organization Plan</span>
              <NavCountBadge count={notificationCounts.activityPlan} />
            </button>
            <button
              onClick={() => selectTab("resolutions")}
              className={`w-full flex items-center gap-3 px-3 py-3 rounded-xl border-l-4 border-transparent transition-all text-left cursor-pointer ${
                activeTab === "resolutions"
                  ? "bg-[#601520] text-[#D4AF37] border-[#D4AF37] shadow-md"
                  : "text-rose-100/80 hover:bg-[#58111A] hover:text-white"
              }`}
            >
              <FileCheckIcon
                className={`w-4 h-4 ${activeTab === "resolutions" ? "text-[#D4AF37]" : "text-rose-200/60"}`}
              />
              <span>Resolutions</span>
              <NavCountBadge count={notificationCounts.resolutions} />
            </button>
            <button
              onClick={() => setActiveTab("directors")}
              className={`w-full flex items-center gap-3 px-3 py-3 rounded-xl border-l-4 border-transparent transition-all text-left cursor-pointer ${
                activeTab === "directors"
                  ? "bg-[#601520] text-[#D4AF37] border-[#D4AF37] shadow-md"
                  : "text-rose-100/80 hover:bg-[#58111A] hover:text-white"
              }`}
            >
              <UserGroupIcon
                className={`w-4 h-4 ${activeTab === "directors" ? "text-[#D4AF37]" : "text-rose-200/60"}`}
              />
              <span>Directors</span>
            </button>
          </nav>
        </div>

        <div className="pt-6 border-t border-[#601520] space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-[#D4AF37]/20 border border-[#D4AF37]/40 flex items-center justify-center text-[#D4AF37] font-bold text-xs">
              {adminName.charAt(0)}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-rose-100 truncate">
                {adminName}
              </p>
              <p className="text-[10px] text-rose-300/70 truncate">
                {adminEmail}
              </p>
            </div>
          </div>
          <LogoutButton variant="sidebar" showConfirmModal={true} />
        </div>
      </aside>

      {/* MAIN CONTENT AREA */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white/80 backdrop-blur-md border-b border-slate-200/80 px-8 py-4 flex items-center justify-between sticky top-0 z-10">
          <div className="flex items-center gap-2">
            <ShieldCheckIcon className="w-5 h-5 text-[#4A0E17]" />
            <span className="text-xs font-bold text-[#4A0E17] uppercase tracking-wider hidden sm:inline-block">
              Marinduque State University · OVPSAS Dashboard
            </span>
          </div>

          <div className="flex items-center gap-4 text-xs ml-auto">
            <span className="px-3 py-1 rounded-full bg-[#D4AF37]/15 border border-[#D4AF37]/40 text-[#7A610D] font-bold tracking-tight shadow-2xs">
              {formatAcademicPeriod(academicPeriod)}
            </span>
          </div>
        </header>

        <MobileTabBar
          activeItem={activeTab}
          onChange={selectTab}
          items={[
            {
              id: "overview",
              label: "Overview",
              shortLabel: "Overview",
              icon: <OverviewIcon />,
            },
            {
              id: "organizations",
              label: "Organizations",
              shortLabel: "Orgs",
              icon: <BuildingIcon />,
            },
            {
              id: "colleges",
              label: "Colleges",
              icon: <GraduationCapIcon />,
            },
            {
              id: "annual-report",
              label: "Accomplishment Report",
              shortLabel: "Accomp. Report",
              icon: <AnnualReportIcon />,
              count: notificationCounts.annualReport,
            },
            {
              id: "activity-plan",
              label: "Organization Plan",
              shortLabel: "Org Plan",
              icon: <ActivityPlanIcon />,
              count: notificationCounts.activityPlan,
            },
            {
              id: "resolutions",
              label: "Resolutions",
              shortLabel: "Resolutions",
              icon: <FileCheckIcon />,
              count: notificationCounts.resolutions,
            },
            {
              id: "directors",
              label: "Directors",
              shortLabel: "Directors",
              icon: <UserGroupIcon />,
            },
          ]}
        />

        <main className="p-4 pb-24 sm:p-6 sm:pb-24 md:p-8 md:pb-8 max-w-6xl w-full mx-auto space-y-8">
          {activeTab === "overview" ? (
            <section className="space-y-6">
              <div>
                <h2 className="text-2xl font-extrabold text-[#4A0E17] tracking-tight">
                  OVPSAS Overview
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Monitor recognized organizations, adviser assignments, and
                  the resolution signatory chain.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs flex items-center justify-between">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Total Recognized
                    </p>
                    <h3 className="text-2xl font-black text-[#4A0E17] mt-1">
                      {organizations.length}
                    </h3>
                  </div>
                  <div className="p-3 bg-[#4A0E17]/5 rounded-xl text-[#4A0E17]">
                    <BuildingIcon className="w-6 h-6" />
                  </div>
                </div>

                <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs flex items-center justify-between">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Clearance Status
                    </p>
                    <h3 className="text-2xl font-black text-emerald-700 mt-1">
                      Operational
                    </h3>
                  </div>
                  <div className="p-3 bg-emerald-50 rounded-xl text-emerald-700">
                    <FileCheckIcon className="w-6 h-6" />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={openAdviserModal}
                  className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs flex items-center justify-between w-full text-left transition-all hover:border-[#D4AF37]/50 hover:shadow-md cursor-pointer group"
                >
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Advisers Assigned
                    </p>
                    <h3 className="text-2xl font-black text-[#8B6E10] mt-1">
                      {advisers.length}
                    </h3>
                    <span className="text-[10px] font-semibold text-[#8B6E10]/70 group-hover:text-[#8B6E10]">
                      View adviser accounts →
                    </span>
                  </div>
                  <div className="p-3 bg-[#D4AF37]/15 rounded-xl text-[#8B6E10]">
                    <UserGroupIcon className="w-6 h-6" />
                  </div>
                </button>
              </div>

              <SignatoryStatusCard currentStage="ovpsas" />

              <AcademicPeriodSettings
                organization={null}
                onUpdated={setAcademicPeriod}
              />
            </section>
          ) : activeTab === "colleges" ? (
            <CollegeCatalog />
          ) : activeTab === "annual-report" ? (
            <OrganizationDocumentWorkspace
              documentType="Annual Report"
              reviewRole="admin"
              colleges={colleges}
              academicPeriodKey={`${academicPeriod.academicYear}:${academicPeriod.semester}`}
            />
          ) : activeTab === "activity-plan" ? (
            <OrganizationDocumentWorkspace
              documentType="Activity Plan"
              reviewRole="admin"
              colleges={colleges}
              academicPeriodKey={`${academicPeriod.academicYear}:${academicPeriod.semester}`}
            />
          ) : activeTab === "resolutions" ? (
            <AdminResolutionWorkspace
              colleges={colleges}
              onReviewed={() => markNotificationsSeen("resolutions")}
            />
          ) : activeTab === "directors" ? (
            <section className="space-y-6">
              <div>
                <h1 className="text-2xl font-extrabold text-[#4A0E17] tracking-tight">
                  Directors
                </h1>
                <p className="text-xs text-slate-500 mt-1">
                  Register global directors who review resolutions after the
                  dean and before OVPSAS final approval. Directors see every
                  organization.
                </p>
              </div>

              <form
                onSubmit={handleRegisterDirector}
                className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 space-y-4"
              >
                <h2 className="text-sm font-extrabold text-[#4A0E17]">
                  Register Director
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-[#4A0E17] mb-1">
                      Full Name
                    </label>
                    <input
                      type="text"
                      value={directorForm.name}
                      onChange={(e) =>
                        setDirectorForm((prev) => ({
                          ...prev,
                          name: e.target.value,
                        }))
                      }
                      placeholder="Juan Dela Cruz"
                      className="w-full px-3 py-2.5 border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-[#4A0E17]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#4A0E17] mb-1">
                      Email Address
                    </label>
                    <input
                      type="email"
                      value={directorForm.email}
                      onChange={(e) =>
                        setDirectorForm((prev) => ({
                          ...prev,
                          email: e.target.value,
                        }))
                      }
                      placeholder="director@marsu.edu.ph"
                      className="w-full px-3 py-2.5 border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-[#4A0E17]"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={isDirectorSubmitting}
                    className="px-4 py-2.5 bg-[#4A0E17] hover:bg-[#601520] text-white font-bold text-xs rounded-xl transition-all cursor-pointer disabled:opacity-50"
                  >
                    {isDirectorSubmitting
                      ? "Registering..."
                      : "Register Director"}
                  </button>
                </div>
                <p className="text-[10px] text-slate-400">
                  The director receives an account setup email valid for 24
                  hours and logs in to the Director Portal.
                </p>
              </form>

              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
                <div className="px-6 py-4 bg-[#4A0E17]/5 border-b border-slate-200/80 flex items-center justify-between text-xs font-bold text-[#4A0E17]">
                  <span>Director Accounts</span>
                  <span className="text-slate-400 font-normal">
                    Showing {directors.length} account/s
                  </span>
                </div>
                {isDirectorLoading ? (
                  <div className="py-12 text-center text-xs text-slate-400">
                    Loading director accounts...
                  </div>
                ) : directors.length > 0 ? (
                  <div className="divide-y divide-slate-100">
                    {directors.map((director) => (
                      <div
                        key={director._id}
                        className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-full bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center text-[#8B6E10] font-bold text-xs shrink-0">
                            {(director.name || "D").charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[#4A0E17] truncate">
                              {director.name}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">
                              {director.email}
                            </p>
                            <p className="text-[10px] text-slate-400">
                              {director.status || "Pending"}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteDirector(director)}
                          className="px-3 py-2 rounded-lg border border-[#4A0E17]/30 bg-white text-[#4A0E17] hover:bg-[#4A0E17]/5 transition-all cursor-pointer font-semibold text-xs self-end sm:self-center"
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="py-12 text-center text-xs text-slate-400">
                    No director accounts yet. Register the first director above.
                  </div>
                )}
              </div>
            </section>
          ) : (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2">
                <div>
                  <h1 className="text-2xl font-extrabold text-[#4A0E17] tracking-tight">
                    Recognized Student Organizations
                  </h1>
                  <p className="text-xs text-slate-500 mt-1">
                    Official directory and accreditation management under OVPSAS
                    guidelines.
                  </p>
                </div>

                <button
                  onClick={openCreateModal}
                  className="px-4 py-2.5 bg-[#4A0E17] hover:bg-[#601520] text-white font-bold text-xs rounded-xl transition-all shadow-md hover:shadow-lg cursor-pointer self-start sm:self-auto flex items-center gap-2 active:scale-98"
                >
                  <PlusIcon className="w-4 h-4 text-white" />
                  <span>Register Organization</span>
                </button>
              </div>

              <section className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-xs font-extrabold uppercase tracking-wide text-[#4A0E17]">
                      Organization Directory
                    </h2>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Parent organizations with their suborganizations and
                      classes nested below.
                    </p>
                  </div>
                  <span className="rounded-full border border-slate-200 bg-white px-3 py-1 text-[10px] font-bold text-slate-500">
                    {sortedOrganizations.length} organization
                    {sortedOrganizations.length === 1 ? "" : "s"}
                  </span>
                </div>

                {sortedOrganizations.length > 0 ? (
                  <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
                    {topLevelOrganizations.map((org) =>
                      renderOrganizationNode(org),
                    )}
                  </div>
                ) : (
                  <div className="space-y-2 rounded-2xl border border-dashed border-slate-200 bg-white py-16 text-center text-xs text-slate-400">
                    <BuildingIcon className="mx-auto h-8 w-8 text-slate-300" />
                    <p className="font-medium">
                      No registered student organizations found.
                    </p>
                  </div>
                )}
              </section>
            </>
          )}
        </main>
      </div>

      {/* MODAL: REGISTER ORGANIZATION */}
      {isModalOpen && (
        <div className="modal-backdrop">
          <div className="modal-panel max-w-md p-5 sm:p-6 space-y-5">
            <div className="border-b border-slate-100 pb-3 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-[#4A0E17]">
                  {editingOrg
                    ? "Edit Recognized Organization"
                    : "Register Student Organization"}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {editingOrg
                    ? "Update the official organization record and recognition details."
                    : "Accredit a new student entity under OVPSAS."}
                </p>
              </div>
              <button
                type="button"
                onClick={closeOrgModal}
                className="text-slate-400 hover:text-[#4A0E17] text-sm font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form
              onSubmit={handleSaveOrganization}
              className="space-y-4 text-xs"
            >
              <div>
                <label className="block text-[#4A0E17] font-bold mb-1">
                  Organization Full Name
                </label>
                <input
                  type="text"
                  name="name"
                  required
                  placeholder="Society of Information Technology Enthusiasts"
                  value={newOrg.name}
                  onChange={handleInputChange}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:border-[#4A0E17] focus:ring-1 focus:ring-[#4A0E17]"
                />
              </div>

              <div>
                <label className="block text-[#4A0E17] font-bold mb-1">
                  Organization Type
                </label>
                <input type="hidden" name="organizationType" value="parent" />
                <p className="mt-1 text-[10px] font-medium text-slate-500">
                  OVPSAS registers parent organizations. Organization leaders
                  register their own suborganizations from the organization
                  portal.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[#4A0E17] font-bold mb-1">
                    Acronym / Code
                  </label>
                  <input
                    type="text"
                    name="acronym"
                    required
                    placeholder="SITE"
                    value={newOrg.acronym}
                    onChange={handleInputChange}
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:border-[#4A0E17] focus:ring-1 focus:ring-[#4A0E17]"
                  />
                </div>

                <div>
                  <label className="block text-[#4A0E17] font-bold mb-1">
                    College Unit
                  </label>
                  <select
                    name="college"
                    required
                    value={newOrg.college}
                    onChange={handleInputChange}
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:border-[#4A0E17] bg-white truncate"
                  >
                    <option value="" disabled>
                      Select college
                    </option>
                    {colleges.map((college) => (
                      <option key={college._id} value={college.name}>
                        {college.name} ({college.code})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {editingOrg ? (
                <div>
                  <label className="block text-[#4A0E17] font-bold mb-1">
                    Surname of Student Leader / President
                  </label>
                  <input
                    type="text"
                    name="president"
                    required
                    placeholder="Dela Cruz"
                    value={newOrg.president}
                    onChange={handleInputChange}
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:border-[#4A0E17] focus:ring-1 focus:ring-[#4A0E17]"
                  />
                  <p className="mt-1 text-[10px] font-medium text-slate-500">
                    Enter the surname only. The leader will complete their first
                    name, M.I., and suffix in the organization dashboard.
                  </p>
                </div>
              ) : (
                <div>
                  <label className="block text-[#4A0E17] font-bold mb-1">
                    Surname of Faculty Adviser
                  </label>
                  <input
                    type="text"
                    name="adviser"
                    required
                    placeholder="Dela Cruz"
                    value={newOrg.adviser}
                    onChange={handleInputChange}
                    className="w-full px-3 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:border-[#4A0E17] focus:ring-1 focus:ring-[#4A0E17]"
                  />
                  <p className="mt-1 text-[10px] font-medium text-slate-500">
                    Enter the surname only. The adviser will receive the account
                    invitation and will manage the organization officers.
                  </p>
                </div>
              )}

              <div>
                <label className="block text-[#4A0E17] font-bold mb-1">
                  Official Organization Email
                </label>
                <input
                  type="email"
                  name="email"
                  required
                  placeholder="site@marsu.edu.ph"
                  value={newOrg.email}
                  onChange={handleInputChange}
                  className="w-full px-3 py-2.5 border border-slate-200 rounded-xl focus:outline-none focus:border-[#4A0E17] focus:ring-1 focus:ring-[#4A0E17]"
                />
              </div>

              <div className="pt-3 flex items-center justify-end gap-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={closeOrgModal}
                  className="px-4 py-2.5 border border-[#4A0E17]/30 bg-white rounded-xl text-[#4A0E17] hover:bg-[#4A0E17]/5 transition-colors cursor-pointer font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 bg-[#4A0E17] hover:bg-[#601520] text-white font-bold text-xs rounded-xl transition-all cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting
                    ? "Saving..."
                    : editingOrg
                      ? "Update Organization"
                      : "Save Organization"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ADVISER ACCOUNTS */}
      {isAdviserModalOpen && (
        <div className="modal-backdrop">
          <div className="modal-panel max-w-lg p-5 sm:p-6 space-y-5">
            <div className="border-b border-slate-100 pb-3 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-[#4A0E17]">
                  Adviser Accounts
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Faculty advisers registered across all organizations.
                </p>
              </div>
              <button
                type="button"
                onClick={closeAdviserModal}
                className="text-slate-400 hover:text-[#4A0E17] text-sm font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            {isAdviserLoading ? (
              <div className="py-12 text-center text-xs text-slate-400 space-y-2">
                <UserGroupIcon className="w-8 h-8 mx-auto text-slate-300 animate-pulse" />
                <p className="font-medium">Loading adviser accounts...</p>
              </div>
            ) : adviserError ? (
              <div className="border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-800">
                {adviserError}
              </div>
            ) : advisers.length > 0 ? (
              <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                {advisers.map((adviser) => (
                  <div
                    key={adviser._id}
                    className="flex items-center gap-3 p-3 rounded-xl border border-slate-200/80 bg-slate-50/50"
                  >
                    <div className="w-9 h-9 rounded-full bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center text-[#8B6E10] font-bold text-xs shrink-0">
                      {(adviser.name || "A").charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-[#4A0E17] truncate">
                        {adviser.name}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {adviser.email}
                      </p>
                      <p className="text-[10px] text-slate-400 truncate">
                        {adviser.organization
                          ? `${adviser.organization.name} (${adviser.organization.acronym || "N/A"})`
                          : "No organization assigned"}
                      </p>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-full border font-bold text-[10px] shrink-0 ${
                        adviser.hasAccount
                          ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                          : "bg-amber-50 border-amber-200 text-amber-800"
                      }`}
                    >
                      {adviser.hasAccount ? "Account Active" : "No Account Yet"}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-12 text-center text-xs text-slate-400 space-y-2">
                <UserGroupIcon className="w-8 h-8 mx-auto text-slate-300" />
                <p className="font-medium">No adviser accounts found yet.</p>
                <p className="text-[10px]">
                  Advisers are added by organization leaders from their
                  dashboard.
                </p>
              </div>
            )}

            <div className="pt-3 flex items-center justify-between border-t border-slate-100">
              <span className="text-[10px] font-semibold text-slate-400">
                Showing {advisers.length} adviser account/s
              </span>
              <button
                type="button"
                onClick={closeAdviserModal}
                className="px-4 py-2.5 border border-[#4A0E17]/30 bg-white rounded-xl text-[#4A0E17] hover:bg-[#4A0E17]/5 transition-colors cursor-pointer font-semibold"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
