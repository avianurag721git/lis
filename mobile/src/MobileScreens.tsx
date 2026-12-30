import { FormEvent, useCallback, useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Socket } from "socket.io-client";
import { ordersApi } from "@lis/features/orders/orders.service";
import { samplesApi } from "@lis/features/samples/samples.service";
import { logisticsApi, HomeCollectionTrip } from "@lis/features/logistics/logistics.service";
import { LiveTrackingMap, MapPoint, useGeolocationWatch } from "@lis/features/logistics/LiveTrackingMap";
import { pathologistApi, PathologistQueueItem } from "@lis/features/pathologist/pathologist.service";
import { httpClient } from "@lis/services/http";
import { connectRealtime, requestedRealtimeTenant } from "@lis/services/realtime";
import { useTenant } from "@lis/modules/tenant/tenant.context";
import { BarcodeCameraButton } from "@lis/features/samples/BarcodeCameraButton";
import { deskOrigin } from "@lis/utils/nativeApp";

const apiError = (err: unknown, fallback: string): string =>
  (err as { response?: { data?: { message?: string } } })?.response?.data?.message ?? fallback;

const geocodeAddress = async (address: string): Promise<{ lat: number; lng: number } | null> => {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(address)}&limit=1`,
      { headers: { "Accept-Language": "en" } }
    );
    const rows = (await res.json()) as Array<{ lat: string; lon: string }>;
    if (!rows[0]) return null;
    return { lat: parseFloat(rows[0].lat), lng: parseFloat(rows[0].lon) };
  } catch {
    return null;
  }
};

export const MobileCollectScreen = (): JSX.Element => {
  const qc = useQueryClient();
  const { tenantId } = useTenant();
  const [msg, setMsg] = useState("");
  const [barcode, setBarcode] = useState("");
  const [phoneTail, setPhoneTail] = useState("");
  const [activeTrips, setActiveTrips] = useState<Record<string, HomeCollectionTrip>>({});
  const [trackingOrderId, setTrackingOrderId] = useState<string | null>(null);
  const [socketRef, setSocketRef] = useState<Socket | null>(null);

  const { data: orders = [], isLoading, error } = useQuery({
    queryKey: ["home-collection"],
    queryFn: () => ordersApi.homeCollection(),
    refetchInterval: 20_000
  });

  const { data: pendingSamples = [] } = useQuery({
    queryKey: ["pending-collection"],
    queryFn: () => samplesApi.list("PENDING_COLLECTION"),
    refetchInterval: 20_000
  });

  useEffect(() => {
    if (orders.length === 0) return;
    let cancelled = false;
    void Promise.all(orders.map((row) => logisticsApi.getTripByOrder(row.order.id).catch(() => null))).then((trips) => {
      if (cancelled) return;
      const next: Record<string, HomeCollectionTrip> = {};
      trips.forEach((trip, index) => {
        const orderId = orders[index]?.order.id;
        if (trip && trip.status === "ACTIVE" && orderId) next[orderId] = trip;
      });
      setActiveTrips((prev) => ({ ...next, ...prev }));
    });
    return () => {
      cancelled = true;
    };
  }, [orders]);

  useEffect(() => {
    if (!tenantId) return;
    const socket = connectRealtime((s) => s.emit("join-tenant", requestedRealtimeTenant()));
    setSocketRef(socket);
    return () => {
      socket.disconnect();
    };
  }, [tenantId]);

  const emitLocation = useCallback(
    (coords: { latitude: number; longitude: number }) => {
      if (!trackingOrderId || !socketRef) return;
      const trip = activeTrips[trackingOrderId];
      if (!trip) return;
      socketRef.emit("phleb:location-update", {
        tripId: trip.id,
        latitude: coords.latitude,
        longitude: coords.longitude
      });
    },
    [activeTrips, socketRef, trackingOrderId]
  );

  useGeolocationWatch(Boolean(trackingOrderId), emitLocation);

  const startTrip = useMutation({
    mutationFn: async (input: { orderId: string; collectionAddress: string | null }) => {
      const geo = input.collectionAddress ? await geocodeAddress(input.collectionAddress) : null;
      return logisticsApi.startTrip({
        orderId: input.orderId,
        ...(input.collectionAddress ? { destinationAddress: input.collectionAddress } : {}),
        ...(geo ? { destinationLat: geo.lat, destinationLng: geo.lng } : {})
      });
    },
    onSuccess: (trip, vars) => {
      setActiveTrips((prev) => ({ ...prev, [vars.orderId]: trip }));
      setTrackingOrderId(vars.orderId);
      socketRef?.emit("phleb:trip-started", { tripId: trip.id });
      setMsg("Live location is on. The lab and the patient can follow this visit.");
    },
    onError: (err) => setMsg(apiError(err, "Could not start tracking."))
  });

  const finishTrip = useMutation({
    mutationFn: (input: { orderId: string; tripId: string }) => logisticsApi.completeTrip(input.tripId),
    onSuccess: (_trip, vars) => {
      setActiveTrips((prev) => {
        const next = { ...prev };
        delete next[vars.orderId];
        return next;
      });
      if (trackingOrderId === vars.orderId) setTrackingOrderId(null);
      setMsg("Visit marked complete.");
    },
    onError: (err) => setMsg(apiError(err, "Could not complete the visit."))
  });

  const collect = useMutation({
    mutationFn: (input: { sampleId: string; homeVisit: boolean; patientPhone?: string | null }) => {
      const needsTail = input.homeVisit && Boolean((input.patientPhone ?? "").replace(/\D/g, ""));
      if (needsTail && phoneTail.trim().length !== 4) {
        return Promise.reject({ response: { data: { message: "Enter the last 4 digits of the patient mobile." } } });
      }
      return samplesApi.collect({
        sampleId: input.sampleId,
        ...(needsTail ? { phoneTail: phoneTail.trim() } : {})
      });
    },
    onSuccess: async () => {
      setMsg("Sample marked collected.");
      await qc.invalidateQueries({ queryKey: ["home-collection"] });
      await qc.invalidateQueries({ queryKey: ["pending-collection"] });
    },
    onError: (err) => setMsg(apiError(err, "Could not mark the sample collected."))
  });

  const scan = (event: FormEvent): void => {
    event.preventDefault();
    if (!barcode.trim()) return;
    void samplesApi
      .rapidScan({
        barcode: barcode.trim(),
        ...(phoneTail.trim() ? { phoneTail: phoneTail.trim() } : {})
      })
      .then(async (result) => {
        setMsg(`${result.sample.barcode} → ${result.action}`);
        setBarcode("");
        await qc.invalidateQueries({ queryKey: ["home-collection"] });
        await qc.invalidateQueries({ queryKey: ["pending-collection"] });
      })
      .catch((err) => setMsg(apiError(err, "Barcode was not recognised.")));
  };

  return (
    <>
      <form className="mcard" onSubmit={scan}>
        <h2>Scan a tube</h2>
        <p className="meta">Barcode collect works for walk-in and home visits.</p>
        <div className="mrow">
          <input
            className="mfield"
            value={barcode}
            onChange={(e) => setBarcode(e.target.value)}
            placeholder="Tube barcode"
            inputMode="text"
            autoCapitalize="characters"
          />
          <button className="mbtn" type="submit">
            Scan
          </button>
        </div>
        <input
          className="mfield"
          style={{ marginTop: 8 }}
          value={phoneTail}
          onChange={(e) => setPhoneTail(e.target.value.replace(/\D/g, "").slice(0, 4))}
          placeholder="Home visit: last 4 digits of patient mobile"
          inputMode="numeric"
          maxLength={4}
        />
        <div style={{ marginTop: 8 }}>
          <BarcodeCameraButton onCode={(code) => setBarcode(code)} />
        </div>
      </form>
      {msg ? <p className="mnote ok">{msg}</p> : null}
      {error ? <p className="mnote err">Could not load today’s collections.</p> : null}
      {isLoading ? <p className="mnote">Loading collections…</p> : null}
      {orders.map((row) => {
        const trip = activeTrips[row.order.id];
        const tracking = trackingOrderId === row.order.id;
        return (
          <article className="mcard" key={row.order.id}>
            <h2>{row.patientName}</h2>
            <p className="meta">
              {row.order.orderNumber}
              {row.patientPhone ? ` · ${row.patientPhone}` : ""}
              <br />
              {row.collectionAddress || "No address on the order"}
              <br />
              {row.order.assignedPhlebotomistName
                ? `Assigned to ${row.order.assignedPhlebotomistName}`
                : "Unassigned visit"}
              {row.order.preferredCollectionTime
                ? ` · ${new Date(row.order.preferredCollectionTime).toLocaleString()}`
                : ""}
            </p>
            <div className="mrow">
              {row.patientPhone ? (
                <a className="mbtn ghost" href={`tel:${row.patientPhone}`}>
                  Call
                </a>
              ) : null}
              {row.collectionAddress ? (
                <a
                  className="mbtn ghost"
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(row.collectionAddress)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Directions
                </a>
              ) : null}
            </div>
            <div className="mrow">
              {trip ? (
                <>
                  {!tracking ? (
                    <button type="button" className="mbtn" onClick={() => setTrackingOrderId(row.order.id)}>
                      Resume sharing location
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="mbtn ghost"
                    disabled={finishTrip.isPending}
                    onClick={() => finishTrip.mutate({ orderId: row.order.id, tripId: trip.id })}
                  >
                    {tracking ? "Stop sharing location" : "End visit"}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="mbtn"
                  disabled={startTrip.isPending}
                  onClick={() =>
                    startTrip.mutate({ orderId: row.order.id, collectionAddress: row.collectionAddress })
                  }
                >
                  Start visit & share GPS
                </button>
              )}
              {tracking ? <span className="mchip">Live</span> : null}
            </div>
            <div style={{ marginTop: 10 }}>
              {row.samples.map((sample) => (
                <div className="mentry" key={sample.id}>
                  <span>
                    {sample.barcode}
                    <br />
                    <span className="mnote">
                      {sample.sampleType} · {sample.status}
                    </span>
                  </span>
                  {sample.status === "PENDING_COLLECTION" ? (
                    <button
                      type="button"
                      className="mbtn"
                      onClick={() => collect.mutate({ sampleId: sample.id, homeVisit: true, patientPhone: row.patientPhone })}
                    >
                      Collect
                    </button>
                  ) : (
                    <span className="mchip">{sample.status}</span>
                  )}
                </div>
              ))}
            </div>
          </article>
        );
      })}
      {!isLoading && orders.length === 0 ? <p className="mnote">No open home-collection orders.</p> : null}
      {pendingSamples.filter((sample) => !orders.some((row) => row.order.id === sample.orderId)).length > 0 ? (
        <section className="mcard">
          <h2>Walk-in tubes waiting</h2>
          <p className="meta">These are booked at the desk and still need collection.</p>
          {pendingSamples
            .filter((sample) => !orders.some((row) => row.order.id === sample.orderId))
            .slice(0, 30)
            .map((sample) => (
              <div className="mentry" key={sample.id}>
                <span>
                  {sample.barcode}
                  <br />
                  <span className="mnote">
                    {sample.sampleType} · {sample.tubeColor}
                  </span>
                </span>
                <button
                  type="button"
                  className="mbtn"
                  onClick={() => collect.mutate({ sampleId: sample.id, homeVisit: false })}
                >
                  Collect
                </button>
              </div>
            ))}
        </section>
      ) : null}
    </>
  );
};

export const MobileReceiveScreen = (): JSX.Element => {
  const qc = useQueryClient();
  const [barcode, setBarcode] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [msg, setMsg] = useState("");
  const { data: samples = [], isLoading } = useQuery({
    queryKey: ["mobile-receive"],
    queryFn: async () => {
      const all = await samplesApi.list();
      return all.filter((sample) => sample.status === "COLLECTED" || sample.status === "IN_TRANSIT");
    },
    refetchInterval: 20_000
  });

  const receive = useMutation({
    mutationFn: (input: { barcode: string; accept: boolean; rejectionReason?: string }) =>
      samplesApi.receive({
        barcode: input.barcode,
        accept: input.accept,
        ...(input.accept ? {} : { rejectionReason: input.rejectionReason ?? "Rejected at receiving" })
      }),
    onSuccess: async (sample) => {
      setMsg(sample.status === "REJECTED" ? `${sample.barcode} rejected.` : `${sample.barcode} received into the lab.`);
      setBarcode("");
      setRejectReason("");
      await qc.invalidateQueries({ queryKey: ["mobile-receive"] });
    },
    onError: (err) => setMsg(apiError(err, "Could not update that barcode."))
  });

  return (
    <>
      <form
        className="mcard"
        onSubmit={(e) => {
          e.preventDefault();
          if (barcode.trim()) receive.mutate({ barcode: barcode.trim(), accept: true });
        }}
      >
        <h2>Receive a sample</h2>
        <p className="meta">Scan the tube as it arrives at the bench.</p>
        <div className="mrow">
          <input className="mfield" value={barcode} onChange={(e) => setBarcode(e.target.value)} placeholder="Tube barcode" />
          <button className="mbtn" type="submit" disabled={receive.isPending}>
            Receive
          </button>
        </div>
        <div style={{ marginTop: 8 }}>
          <BarcodeCameraButton onCode={(code) => setBarcode(code)} />
        </div>
        <input
          className="mfield"
          style={{ marginTop: 8 }}
          value={rejectReason}
          onChange={(e) => setRejectReason(e.target.value)}
          placeholder="Rejection reason, if the tube cannot be accepted"
        />
      </form>
      {msg ? <p className="mnote ok">{msg}</p> : null}
      {isLoading ? <p className="mnote">Loading collected samples…</p> : null}
      <section className="mcard">
        <h2>Waiting at the door</h2>
        {samples.length === 0 && !isLoading ? <p className="meta">Nothing collected and still outside the lab.</p> : null}
        {samples.slice(0, 30).map((sample) => (
          <div className="mentry" key={sample.id}>
            <span>
              {sample.barcode}
              <br />
              <span className="mnote">{sample.sampleType}</span>
            </span>
            <div className="mrow">
              <button type="button" className="mbtn" onClick={() => receive.mutate({ barcode: sample.barcode, accept: true })}>
                Accept
              </button>
              <button
                type="button"
                className="mbtn warn"
                onClick={() =>
                  receive.mutate({
                    barcode: sample.barcode,
                    accept: false,
                    rejectionReason: rejectReason.trim() || "Rejected at receiving"
                  })
                }
              >
                Reject
              </button>
            </div>
          </div>
        ))}
      </section>
    </>
  );
};

export const MobileApproveScreen = (): JSX.Element => {
  const qc = useQueryClient();
  const [openId, setOpenId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState("");
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState<string[]>([]);

  const { data: queue = [], isLoading, error } = useQuery({
    queryKey: ["pathologist-queue"],
    queryFn: () => pathologistApi.queue(),
    refetchInterval: 20_000
  });

  const approve = useMutation({
    mutationFn: (item: PathologistQueueItem) =>
      pathologistApi.verifySingle({ labResultId: item.labResultId, clinicalImpression: note || null }),
    onSuccess: async () => {
      setMsg("Report signed and released.");
      setNote("");
      setOpenId(null);
      await qc.invalidateQueries({ queryKey: ["pathologist-queue"] });
    },
    onError: (err) => setMsg(apiError(err, "Could not sign this report."))
  });

  const reject = useMutation({
    mutationFn: (item: PathologistQueueItem) =>
      pathologistApi.rejectRerun({ labResultId: item.labResultId, note: note || "Recollect", recollect: true }),
    onSuccess: async () => {
      setMsg("Sent back for recollection.");
      setNote("");
      setOpenId(null);
      await qc.invalidateQueries({ queryKey: ["pathologist-queue"] });
    },
    onError: (err) => setMsg(apiError(err, "Could not reject this result."))
  });

  const batch = useMutation({
    mutationFn: () => pathologistApi.batchVerify({ labResultIds: selected }),
    onSuccess: async (result) => {
      setMsg(`${result.verified.length} report(s) signed.`);
      setSelected([]);
      await qc.invalidateQueries({ queryKey: ["pathologist-queue"] });
    },
    onError: (err) => setMsg(apiError(err, "Could not sign the selected reports."))
  });

  const visible = queue.filter((item) => {
    const q = filter.trim().toLowerCase();
    if (!q) return true;
    return [item.patientName, item.orderNumber, item.testName].some((value) => value.toLowerCase().includes(q));
  });

  return (
    <>
      <p className="mnote">Technician-approved results waiting for your signature.</p>
      <input
        className="mfield"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        placeholder="Search patient, order, or test"
      />
      {selected.length > 0 ? (
        <button type="button" className="mbtn" style={{ marginTop: 8 }} disabled={batch.isPending} onClick={() => batch.mutate()}>
          Sign {selected.length} selected
        </button>
      ) : null}
      {msg ? <p className="mnote ok">{msg}</p> : null}
      {error ? <p className="mnote err">Could not load the approval queue.</p> : null}
      {isLoading ? <p className="mnote">Loading queue…</p> : null}
      {visible.length === 0 && !isLoading ? <p className="mnote">Nothing waiting.</p> : null}
      {visible.map((item) => {
        const open = openId === item.labResultId;
        const critical = item.entries.some((e) => e.isCritical);
        return (
          <article className="mcard" key={item.labResultId}>
            <label className="mrow" style={{ justifyContent: "flex-start", gap: 8 }}>
              <input
                type="checkbox"
                checked={selected.includes(item.labResultId)}
                onChange={(e) =>
                  setSelected((prev) =>
                    e.target.checked ? [...prev, item.labResultId] : prev.filter((id) => id !== item.labResultId)
                  )
                }
              />
              <h2 style={{ margin: 0 }}>{item.patientName}</h2>
            </label>
            <p className="meta">
              {item.orderNumber} · {item.testName}
              {critical ? " · critical value" : ""}
            </p>
            <button type="button" className="mbtn ghost" onClick={() => setOpenId(open ? null : item.labResultId)}>
              {open ? "Hide results" : "Review"}
            </button>
            {open ? (
              <>
                {item.entries.map((entry) => (
                  <div className="mentry" key={entry.id}>
                    <span>{entry.parameterName}</span>
                    <strong className={entry.isCritical || entry.isAbnormal ? "bad" : undefined}>
                      {entry.valueText ?? entry.value ?? "—"} {entry.unit ?? ""} {entry.flag ?? ""}
                      <br />
                      <span className="mnote">{entry.referenceRange || "No range"}</span>
                    </strong>
                  </div>
                ))}
                <textarea
                  className="mfield"
                  rows={2}
                  placeholder="Clinical note (optional)"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  style={{ marginTop: 8 }}
                />
                <div className="mrow" style={{ marginTop: 10 }}>
                  <button type="button" className="mbtn" disabled={approve.isPending} onClick={() => approve.mutate(item)}>
                    Approve & sign
                  </button>
                  <button type="button" className="mbtn warn" disabled={reject.isPending} onClick={() => reject.mutate(item)}>
                    Reject & recollect
                  </button>
                </div>
              </>
            ) : null}
          </article>
        );
      })}
    </>
  );
};

export const MobileTrackScreen = (): JSX.Element => {
  const { tenantId } = useTenant();
  const [live, setLive] = useState<Record<string, { lat: number; lng: number }>>({});
  const { data: trips = [], isLoading, error } = useQuery({
    queryKey: ["logistics-active-trips"],
    queryFn: () => logisticsApi.listActiveTrips(),
    refetchInterval: 20_000
  });

  useEffect(() => {
    if (!tenantId) return;
    const socket = connectRealtime((s) => s.emit("join-trip-ops", requestedRealtimeTenant()));
    socket.on(
      "trip:location",
      (payload: { data?: { tripId?: string; latitude: number; longitude: number } }) => {
        const data = payload.data;
        if (!data?.tripId) return;
        setLive((prev) => ({ ...prev, [data.tripId!]: { lat: data.latitude, lng: data.longitude } }));
      }
    );
    return () => {
      socket.disconnect();
    };
  }, [tenantId]);

  const points: MapPoint[] = trips.flatMap((trip) => {
    const pos = live[trip.id];
    const lat = pos?.lat ?? trip.lastLat;
    const lng = pos?.lng ?? trip.lastLng;
    const out: MapPoint[] = [];
    if (lat != null && lng != null) {
      out.push({
        id: trip.id,
        lat,
        lng,
        label: trip.phlebotomistName || "Collector",
        kind: "phleb"
      });
    }
    if (trip.destinationLat != null && trip.destinationLng != null) {
      out.push({
        id: `${trip.id}-dest`,
        lat: trip.destinationLat,
        lng: trip.destinationLng,
        label: trip.patientName || "Patient",
        kind: "destination"
      });
    }
    return out;
  });

  return (
    <>
      <section className="mcard">
        <h2>Collectors out now</h2>
        <p className="meta">A collector goes stale if their phone has not sent a location for 3 minutes.</p>
        {points.length > 0 ? <LiveTrackingMap points={points} /> : <p className="meta">No live positions yet.</p>}
      </section>
      {isLoading ? <p className="mnote">Loading trips…</p> : null}
      {error ? <p className="mnote err">Could not load collector locations.</p> : null}
      {trips.length === 0 && !isLoading && !error ? <p className="mnote">No collector is on a visit.</p> : null}
      {trips.map((trip) => (
        <article className="mcard" key={trip.id}>
          <h2>{trip.phlebotomistName || "Collector"}</h2>
          <p className="meta">
            {trip.orderNumber || "Order"} · {trip.patientName || "Patient"}
            <br />
            {trip.destinationAddress || "Address not set"}
            <br />
            {trip.lastLocationAt ? `Last ping ${new Date(trip.lastLocationAt).toLocaleTimeString()}` : "No location ping yet"}
          </p>
          <span className={trip.locationStale ? "mchip warn" : "mchip"}>{trip.locationStale ? "Location stale" : "Sharing location"}</span>
        </article>
      ))}
    </>
  );
};

type MyReport = {
  orderId: string;
  orderNumber: string;
  patientName: string;
  hasPdf: boolean;
  viewUrl: string | null;
  status?: string;
  collectionType?: string;
};

export const MobileReportsScreen = (): JSX.Element => {
  const qc = useQueryClient();
  const [passcode, setPasscode] = useState("");
  const [factor, setFactor] = useState("");
  const [claimMsg, setClaimMsg] = useState("");
  const { data, isLoading, error } = useQuery({
    queryKey: ["my-reports"],
    queryFn: async () => {
      const { data: body } = await httpClient.get<{ success: true; data: { reports: MyReport[] } }>("/api/reports/my");
      return body.data.reports;
    }
  });

  const claim = async (): Promise<void> => {
    const raw = passcode.trim();
    const code = raw.includes("/") ? (raw.split("?")[0]?.split("/").pop() ?? "") : raw;
    if (!code || !factor.trim()) {
      setClaimMsg("Enter the report code and your mobile last 4 digits or date of birth.");
      return;
    }
    try {
      const body = /^\d{4}$/.test(factor.trim()) ? { mobileLast4: factor.trim() } : { dob: factor.trim() };
      await httpClient.post(`/api/reports/my/claim/${encodeURIComponent(code)}`, body);
      setPasscode("");
      setFactor("");
      setClaimMsg("Record linked.");
      await qc.invalidateQueries({ queryKey: ["my-reports"] });
    } catch (err) {
      setClaimMsg(apiError(err, "Could not link this report."));
    }
  };

  return (
    <>
      <p className="mnote">Reports released to this account. Link a record with the code from your SMS or WhatsApp.</p>
      <form
        className="mcard"
        onSubmit={(e) => {
          e.preventDefault();
          void claim();
        }}
      >
        <h2>Link a report</h2>
        <input className="mfield" value={passcode} onChange={(e) => setPasscode(e.target.value)} placeholder="Report code or link" />
        <input
          className="mfield"
          style={{ marginTop: 8 }}
          value={factor}
          onChange={(e) => setFactor(e.target.value)}
          placeholder="Mobile last 4 digits or DOB YYYY-MM-DD"
        />
        <button className="mbtn" type="submit" style={{ marginTop: 8 }}>
          Link record
        </button>
        {claimMsg ? <p className="mnote">{claimMsg}</p> : null}
      </form>
      {isLoading ? <p className="mnote">Loading reports…</p> : null}
      {error ? <p className="mnote err">Could not load reports.</p> : null}
      {(data ?? []).length === 0 && !isLoading && !error ? <p className="mnote">No released reports yet.</p> : null}
      {(data ?? []).map((report) => (
        <article className="mcard" key={report.orderId}>
          <h2>{report.patientName}</h2>
          <p className="meta">
            {report.orderNumber}
            {report.status ? ` · ${report.status}` : ""}
          </p>
          <div className="mrow">
            {report.viewUrl ? (
              <a className="mbtn" href={report.viewUrl} style={{ display: "inline-block", textDecoration: "none" }}>
                Open report
              </a>
            ) : (
              <span className="mchip">{report.hasPdf ? "PDF ready" : "Pending"}</span>
            )}
            {report.collectionType === "HOME_COLLECTION" ? (
              <a className="mbtn ghost" href={`${deskOrigin()}/track-phleb/${report.orderId}`} style={{ textDecoration: "none" }}>
                Track collector
              </a>
            ) : null}
          </div>
        </article>
      ))}
    </>
  );
};

export const MobileDispatchScreen = (): JSX.Element => {
  const qc = useQueryClient();
  const [filter, setFilter] = useState("");
  const [msg, setMsg] = useState("");
  const orders = useQuery({
    queryKey: ["home-collection"],
    queryFn: () => ordersApi.homeCollection(),
    refetchInterval: 20_000
  });
  const collectors = useQuery({
    queryKey: ["home-collectors"],
    queryFn: () => ordersApi.collectors()
  });
  const assign = useMutation({
    mutationFn: (input: { orderId: string; phlebotomistUserId: string | null }) =>
      ordersApi.assignCollector(input.orderId, { phlebotomistUserId: input.phlebotomistUserId }),
    onSuccess: async () => {
      setMsg("Collector updated.");
      await qc.invalidateQueries({ queryKey: ["home-collection"] });
    },
    onError: (err) => setMsg(apiError(err, "Could not assign that collector."))
  });
  const cancel = useMutation({
    mutationFn: (orderId: string) => ordersApi.cancelVisit(orderId, "Cancelled from mobile dispatch"),
    onSuccess: async () => {
      setMsg("Visit cancelled.");
      await qc.invalidateQueries({ queryKey: ["home-collection"] });
    },
    onError: (err) => setMsg(apiError(err, "Could not cancel that visit."))
  });

  const rows = (orders.data ?? []).filter((row) => {
    const q = filter.trim().toLowerCase();
    if (!q) return true;
    return [row.patientName, row.order.orderNumber, row.collectionAddress, row.patientPhone]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(q));
  });

  return (
    <>
      <p className="mnote">Assign a collector before the visit, or cancel a booking that should not go out.</p>
      <input
        className="mfield"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        placeholder="Search patient, order, or address"
      />
      {msg ? <p className="mnote ok">{msg}</p> : null}
      {orders.isLoading ? <p className="mnote">Loading visits…</p> : null}
      {orders.error ? <p className="mnote err">Could not load home visits.</p> : null}
      {rows.length === 0 && !orders.isLoading ? <p className="mnote">No open home-collection visits.</p> : null}
      {rows.map((row) => (
        <article className="mcard" key={row.order.id}>
          <h2>{row.patientName}</h2>
          <p className="meta">
            {row.order.orderNumber} · {row.patientPhone ?? "no phone"}
            <br />
            {row.collectionAddress || "No address on the order"}
          </p>
          <select
            className="mfield"
            value={row.order.assignedPhlebotomistId ?? ""}
            onChange={(e) =>
              assign.mutate({ orderId: row.order.id, phlebotomistUserId: e.target.value || null })
            }
          >
            <option value="">Unassigned</option>
            {(collectors.data ?? []).map((collector) => (
              <option key={collector.id} value={collector.id}>
                {collector.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="mbtn warn"
            style={{ marginTop: 8 }}
            disabled={cancel.isPending}
            onClick={() => cancel.mutate(row.order.id)}
          >
            Cancel visit
          </button>
        </article>
      ))}
    </>
  );
};
