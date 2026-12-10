import { useCallback, useEffect, useState } from "react";

import { rpcMessage } from "../lib/api";
import { manilaToday } from "../lib/dates";
import { dotReportCsv, type DotReport as Report } from "../lib/dotCsv";
import { navigate } from "../lib/router";
import type { StaffContext } from "../components/StaffGate";

function previousMonth(): string {
  const [y, m] = manilaToday().split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

/** `/reports`: DOT monthly occupancy report (owners and managers), with CSV download. */
export function DotReport({ supabase, property, role }: StaffContext) {
  const [month, setMonth] = useState(previousMonth());
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const allowed = role === "owner" || role === "manager";

  const fetchReport = useCallback(async (m: string) => {
    const { data, error } = await supabase.rpc("dot_monthly_report", { p_property_id: property.id, p_month: `${m}-01` });
    return error ? { error: rpcMessage(error) } : { report: data as Report };
  }, [supabase, property.id]);

  useEffect(() => {
    if (!allowed || !property.has_dot_reports || !/^\d{4}-\d{2}$/.test(month)) return;
    let active = true;
    fetchReport(month).then((r) => {
      if (!active) return;
      setError("error" in r ? (r.error ?? null) : null);
      setReport("report" in r ? (r.report ?? null) : null);
    });
    return () => {
      active = false;
    };
  }, [allowed, property.has_dot_reports, month, fetchReport]);

  function download() {
    if (!report) return;
    const blob = new Blob(["﻿" + dotReportCsv(report, property)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `DOT-${property.slug}-${report.month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="mx-auto min-h-screen max-w-3xl p-4">
      <header className="mb-4 flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">{property.name}</p>
          <h1 className="text-lg font-bold">DOT monthly occupancy report</h1>
        </div>
        <button className="btn-secondary" onClick={() => navigate("/frontdesk")}>Front desk</button>
      </header>

      {!allowed && <p className="rounded-lg bg-amber-50 p-3 text-sm">Only owners and managers can see reports.</p>}
      {allowed && !property.has_dot_reports && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm">DOT reports are not switched on for this property. Ask VELTY Solutions to turn on the add-on.</p>
      )}

      {allowed && property.has_dot_reports && (
        <>
          <div className="flex items-end gap-3 rounded-xl bg-white p-4 shadow-sm ring-1 ring-stone-200">
            <div>
              <label className="label" htmlFor="month">Month</label>
              <input id="month" type="month" className="input" value={month} max={manilaToday().slice(0, 7)} onChange={(e) => setMonth(e.target.value)} />
            </div>
            <button className="btn-primary" disabled={!report} onClick={download}>Download CSV</button>
          </div>

          {error && <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}

          {report && (
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <section className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-stone-200">
                <h2 className="mb-2 font-semibold">Summary · {report.month}</h2>
                <dl className="grid grid-cols-2 gap-y-1 text-sm">
                  <dt className="text-stone-500">Rooms</dt><dd className="text-right tabular-nums">{report.rooms}</dd>
                  <dt className="text-stone-500">Room nights available</dt><dd className="text-right tabular-nums">{report.room_nights_available}</dd>
                  <dt className="text-stone-500">Room nights sold</dt><dd className="text-right tabular-nums">{report.room_nights_sold}</dd>
                  <dt className="font-semibold">Occupancy rate</dt><dd className="text-right font-semibold tabular-nums">{Number(report.occupancy_rate).toFixed(2)}%</dd>
                  <dt className="text-stone-500">Guest arrivals</dt><dd className="text-right tabular-nums">{report.guest_arrivals}</dd>
                  <dt className="text-stone-500">Guest nights</dt><dd className="text-right tabular-nums">{report.guest_nights}</dd>
                  <dt className="text-stone-500">Average stay</dt><dd className="text-right tabular-nums">{Number(report.average_length_of_stay).toFixed(2)} nights</dd>
                  <dt className="text-stone-500">OTA calendar blocks</dt><dd className="text-right tabular-nums">{report.ota_block_nights} room nights</dd>
                </dl>
                {report.ota_block_nights > 0 && (
                  <p className="mt-2 text-xs text-stone-500">Airbnb / Agoda / Booking.com calendar blocks count as sold room nights but carry no guest details. Add those guests by hand if DOT needs them.</p>
                )}
              </section>
              <section className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-stone-200">
                <h2 className="mb-2 font-semibold">Guests by nationality</h2>
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs uppercase text-stone-500"><th>Nationality</th><th className="text-right">Arrivals</th><th className="text-right">Guest nights</th></tr></thead>
                  <tbody>
                    {report.nationalities.length === 0 && <tr><td colSpan={3} className="py-2 text-stone-500">No guests this month.</td></tr>}
                    {report.nationalities.map((n) => (
                      <tr key={n.nationality} className="border-t border-stone-100">
                        <td className="py-1">{n.nationality}</td>
                        <td className="text-right tabular-nums">{n.arrivals ?? 0}</td>
                        <td className="text-right tabular-nums">{n.guest_nights ?? 0}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            </div>
          )}
        </>
      )}
    </div>
  );
}
