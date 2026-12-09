import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import API from "../api/axios";
import SecretaryDashboard from "../component/organization-main/secretaryDashboard";
import { getRedirectPathByRole } from "../util/loginRedirectPage";

export default function OrgSecretaryPage({ user, org }) {
  const navigate = useNavigate();
  const [allowed, setAllowed] = useState(false);

  useEffect(() => {
    let mounted = true;
    API.get("/auth/me")
      .then((currentUser) => {
        if (!mounted) return;
        const normalizedRole = String(currentUser?.role || "")
          .trim()
          .toLowerCase();
        if (normalizedRole !== "secretary") {
          const redirectPath = getRedirectPathByRole(currentUser) || "/";
          navigate(redirectPath === "/org-secretary" ? "/" : redirectPath, {
            replace: true,
          });
          return;
        }
        setAllowed(true);
      })
      .catch(() => {
        // Let the dashboard render when the session check is temporarily
        // unavailable; the API will still enforce the role server-side.
        if (mounted) setAllowed(true);
      });
    return () => {
      mounted = false;
    };
  }, [navigate]);

  if (!allowed) return null;

  return (
    <div className="min-h-screen bg-slate-50">
      <SecretaryDashboard user={user} org={org} />
    </div>
  );
}
