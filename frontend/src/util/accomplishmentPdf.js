import API from "../api/axios";

// The generated Accomplishment Report follows the long bond format used by the
// organization: 8.5 x 13 inches (folio).
export const FOLIO_WIDTH_MM = 215.9;
export const FOLIO_HEIGHT_MM = 330.2;
export const FOLIO_WIDTH_PX = Math.round((FOLIO_WIDTH_MM / 25.4) * 96);
export const FOLIO_HEIGHT_PX = Math.round((FOLIO_HEIGHT_MM / 25.4) * 96);

export const resolveDocumentUrl = (value) => {
  const path = String(value || "").trim();
  if (!path) return "";
  if (/^https?:\/\//i.test(path) || path.startsWith("data:")) return path;
  const apiBase = String(API.defaults.baseURL || "");
  const origin = apiBase.replace(/\/api\/v\d+\/?$/i, "");
  return `${origin}${path.startsWith("/") ? path : `/${path}`}`;
};

const waitForImages = async (element) => {
  const images = Array.from(element.querySelectorAll("img"));
  await Promise.all(
    images.map(
      (image) =>
        new Promise((resolve) => {
          if (image.complete) {
            resolve();
            return;
          }
          image.addEventListener("load", resolve, { once: true });
          image.addEventListener("error", resolve, { once: true });
        }),
    ),
  );
  if (document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Font readiness is best effort.
    }
  }
};

const BURGUNDY = [74, 14, 23];

// Running header and footer drawn as vector text on top of each page image so
// page numbers stay crisp and repeat on every page.
const drawPageFrame = (
  pdf,
  { pageIndex, pageCount, title, periodLabel, orgLabel },
) => {
  const width = FOLIO_WIDTH_MM;
  const height = FOLIO_HEIGHT_MM;
  const margin = 12;

  if (pageIndex > 0) {
    pdf.setDrawColor(...BURGUNDY);
    pdf.setTextColor(...BURGUNDY);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(7.5);
    pdf.text(title, margin, 8);
    pdf.setFont("helvetica", "normal");
    pdf.text(periodLabel, width - margin, 8, { align: "right" });
    pdf.setLineWidth(0.4);
    pdf.line(margin, 10, width - margin, 10);
  }

  pdf.setDrawColor(...BURGUNDY);
  pdf.setLineWidth(0.3);
  pdf.line(margin, height - 12, width - margin, height - 12);
  pdf.setTextColor(90, 90, 90);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(7);
  pdf.text(`${orgLabel} | Generated via SOMIS`, margin, height - 7);
  pdf.text(`Page ${pageIndex + 1} of ${pageCount}`, width - margin, height - 7, {
    align: "right",
  });
};

export async function downloadFolioPdf(element, filename, meta = {}) {
  if (!element) throw new Error("Report preview is not ready.");
  await waitForImages(element);

  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
    import("html2canvas-pro"),
    import("jspdf"),
  ]);

  const previewWidth = element.offsetWidth || FOLIO_WIDTH_PX;
  const totalHeight = Math.max(element.offsetHeight, element.scrollHeight);
  const targetScale = Math.max(
    2,
    ((FOLIO_WIDTH_MM / 25.4) * 300) / previewWidth,
  );
  const pageHeightPx = FOLIO_HEIGHT_PX;
  const mmToPx = 96 / 25.4;
  const headerReservePx = Math.round(12 * mmToPx);
  const footerReservePx = Math.round(14 * mmToPx);

  // Break pages at block boundaries (sections, tables, rows, figures) instead
  // of fixed heights, so an activity or photo is never sliced in half.
  const rootRect = element.getBoundingClientRect();
  const breakCandidates = new Set([0, Math.round(totalHeight)]);
  element
    .querySelectorAll("section, table, tr, figure, .break-inside-avoid, img")
    .forEach((node) => {
      const rect = node.getBoundingClientRect();
      const top = Math.round(rect.top - rootRect.top);
      const bottom = Math.round(rect.bottom - rootRect.top);
      if (top > 0 && top < totalHeight) breakCandidates.add(top);
      if (bottom > 0 && bottom < totalHeight) breakCandidates.add(bottom);
    });
  const sortedBreaks = [...breakCandidates].sort((left, right) => left - right);

  const pages = [];
  let cursor = 0;
  while (cursor < totalHeight - 1) {
    const isCover = pages.length === 0;
    const available = isCover
      ? pageHeightPx
      : pageHeightPx - headerReservePx - footerReservePx;
    const maxEnd = Math.min(totalHeight, cursor + available);
    if (maxEnd >= totalHeight) {
      pages.push({ start: cursor, end: totalHeight });
      break;
    }

    let pageEnd = maxEnd;
    for (let index = sortedBreaks.length - 1; index >= 0; index -= 1) {
      const candidate = sortedBreaks[index];
      if (candidate <= cursor) break;
      if (
        candidate <= maxEnd &&
        candidate >= cursor + available * 0.35
      ) {
        pageEnd = candidate;
        break;
      }
    }
    if (pageEnd <= cursor) pageEnd = maxEnd;
    pages.push({ start: cursor, end: pageEnd });
    cursor = pageEnd;
  }
  if (pages.length === 0) pages.push({ start: 0, end: totalHeight });

  const pageCount = pages.length;
  const pdf = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: [FOLIO_WIDTH_MM, FOLIO_HEIGHT_MM],
  });

  for (let index = 0; index < pages.length; index += 1) {
    const { start, end } = pages[index];
    const sourceHeight = Math.max(1, end - start);
    const isCover = index === 0;

    const canvas = await html2canvas(element, {
      backgroundColor: "#ffffff",
      scale: targetScale,
      useCORS: true,
      logging: false,
      x: 0,
      y: start,
      width: previewWidth,
      height: sourceHeight,
      windowWidth: previewWidth,
      windowHeight: sourceHeight,
    });

    if (index > 0) pdf.addPage();
    // Pages after the cover start below the running header.
    const topOffsetMm = isCover ? 0 : 12;
    pdf.addImage(
      canvas.toDataURL("image/png"),
      "PNG",
      0,
      topOffsetMm,
      FOLIO_WIDTH_MM,
      (sourceHeight * FOLIO_WIDTH_MM) / previewWidth,
    );
    drawPageFrame(pdf, {
      pageIndex: index,
      pageCount,
      title: meta.title || "Accomplishment Report",
      periodLabel: meta.periodLabel || "",
      orgLabel: meta.orgLabel || "",
    });

    canvas.width = 0;
    canvas.height = 0;
  }

  pdf.save(filename);
}

export const RESOLUTION_IMAGE_ACCEPT =
  "image/png,image/jpeg,image/jpg,image/gif,image/webp";

// Printing from the browser uses the same long bond page size as the PDF. The
// page size is injected at print time so the A4 clearance and treasurer reports
// keep their own @page rule.
export const printFolioReport = () => {
  const style = document.createElement("style");
  style.textContent = "@page { size: 215.9mm 330.2mm; margin: 0; }";
  document.head.appendChild(style);
  document.body.classList.add("accomplishment-printing");

  const cleanup = () => {
    style.remove();
    document.body.classList.remove("accomplishment-printing");
    window.removeEventListener("afterprint", cleanup);
  };

  window.addEventListener("afterprint", cleanup);
  window.print();
  window.setTimeout(cleanup, 1500);
};

// Photos are compressed before upload so a report with several proof images
// stays inside the server file limit and the PDF stays light.
export const compressImage = (file, { maxSize = 1600, quality = 0.82 } = {}) =>
  new Promise((resolve) => {
    if (!file || !String(file.type || "").startsWith("image/")) {
      resolve(file);
      return;
    }
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, maxSize / Math.max(image.width, image.height));
      const width = Math.max(1, Math.round(image.width * scale));
      const height = Math.max(1, Math.round(image.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      context.drawImage(image, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            resolve(file);
            return;
          }
          const name = String(file.name || "photo").replace(/\.[^.]+$/, "");
          resolve(
            new File([blob], `${name}.jpg`, {
              type: "image/jpeg",
              lastModified: Date.now(),
            }),
          );
        },
        "image/jpeg",
        quality,
      );
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(file);
    };
    image.src = url;
  });
