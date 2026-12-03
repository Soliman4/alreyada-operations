import { createEngine, ENGINE_PATHS, testMockBase } from "./engine.js";
import { shopifyClientId, scheduledAllowed } from "./env-guards.js";

// const corsHeaders = {
//   "Access-Control-Allow-Origin": "*",
//   "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
//   "Access-Control-Allow-Headers": "Content-Type, Authorization",
// };

// const SHOPIFY_CLIENT_ID = "460e572f3a8fa90fd5a5885e4077c2f5";

// const json = (data, status = 200) =>
//   new Response(JSON.stringify(data, null, 2), {
//     status,
//     headers: {
//       ...corsHeaders,
//       "Content-Type": "application/json; charset=utf-8",
//       "Cache-Control": "no-store",
//     },
//   });

// function normalize(value) {
//   return String(value || "").trim().toLowerCase();
// }


// const SHOPIFY_PROVINCE_ALIASES = {
//   ca: "القاهرة",
//   gz: "الجيزة",
//   alx: "الإسكندرية",
//   gh: "الغربية",
//   dk: "الدقهلية",
// };

// async function findGovernorate(db, value) {
//   const raw = String(value || "").trim();
//   const normalized = normalize(raw);
//   if (!normalized) return null;

//   const knownArabicName = SHOPIFY_PROVINCE_ALIASES[normalized];
//   const candidates = [...new Set([
//     raw,
//     normalized,
//     knownArabicName,
//   ].filter(Boolean))];

//   for (const candidate of candidates) {
//     const candidateNormalized = normalize(candidate);
//     const found = await db.prepare(`
//       SELECT g.id, g.code, g.name_ar, g.name_en
//       FROM governorates g
//       WHERE g.active = 1
//         AND (
//           LOWER(g.code) = ?
//           OR LOWER(g.name_en) = ?
//           OR g.name_ar = ?
//           OR EXISTS (
//             SELECT 1
//             FROM governorate_aliases a
//             WHERE a.governorate_id = g.id
//               AND (LOWER(a.alias) = ? OR a.alias = ?)
//           )
//         )
//       LIMIT 1
//     `).bind(
//       candidateNormalized,
//       candidateNormalized,
//       candidate,
//       candidateNormalized,
//       candidate
//     ).first();

//     if (found) return found;
//   }

//   return null;
// }

// function decodeBase64Url(value) {
//   const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
//   const padded = base64 + "=".repeat((4 - base64.length % 4) % 4);
//   return Uint8Array.from(atob(padded), c => c.charCodeAt(0));
// }

// function decodeJwtPart(value) {
//   return JSON.parse(
//     new TextDecoder().decode(decodeBase64Url(value))
//   );
// }

// async function verifyShopifyToken(request, env) {
//   const authorization = request.headers.get("Authorization") || "";
//   const token = authorization.replace(/^Bearer\s+/i, "").trim();

//   if (!token || !env.SHOPIFY_API_SECRET) {
//     return false;
//   }

//   try {
//     const parts = token.split(".");
//     if (parts.length !== 3) return false;

//     const [encodedHeader, encodedPayload, encodedSignature] = parts;

//     const header = decodeJwtPart(encodedHeader);
//     const claims = decodeJwtPart(encodedPayload);

//     if (header.alg !== "HS256") return false;

//     const key = await crypto.subtle.importKey(
//       "raw",
//       new TextEncoder().encode(env.SHOPIFY_API_SECRET),
//       { name: "HMAC", hash: "SHA-256" },
//       false,
//       ["verify"]
//     );

//     const validSignature = await crypto.subtle.verify(
//       "HMAC",
//       key,
//       decodeBase64Url(encodedSignature),
//       new TextEncoder().encode(`${encodedHeader}.${encodedPayload}`)
//     );

//     if (!validSignature) return false;

//     const now = Math.floor(Date.now() / 1000);

//     if (!claims.exp || claims.exp <= now) return false;
//     if (claims.nbf && claims.nbf > now) return false;

//     const audiences = Array.isArray(claims.aud)
//       ? claims.aud
//       : [claims.aud];

//     if (!audiences.includes(SHOPIFY_CLIENT_ID)) return false;

//     if (!claims.iss || !claims.dest) return false;

//     const issuer = new URL(claims.iss);
//     const destination = new URL(claims.dest);

//     if (
//       issuer.protocol !== "https:" ||
//       destination.protocol !== "https:" ||
//       issuer.hostname !== destination.hostname ||
//       !destination.hostname.endsWith(".myshopify.com") ||
//       !issuer.pathname.endsWith("/admin")
//     ) {
//       return false;
//     }

//     return claims;
//   } catch (error) {
//     console.error("Shopify token verification failed:", error);
//     return false;
//   }
// }

// function validTime(value) {
//   return typeof value === "string" &&
//     /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
// }

// function validateSchedule(days) {
//   if (!Array.isArray(days) || days.length !== 7) {
//     return "Exactly 7 weekdays are required";
//   }

//   const weekdays = new Set();

//   for (const day of days) {
//     if (
//       !Number.isInteger(day.weekday) ||
//       day.weekday < 0 ||
//       day.weekday > 6 ||
//       weekdays.has(day.weekday)
//     ) {
//       return "Invalid or duplicated weekday";
//     }

//     weekdays.add(day.weekday);

//     if (typeof day.enabled !== "boolean") {
//       return "Invalid weekday enabled value";
//     }

//     if (!Array.isArray(day.slots)) {
//       return "Invalid slots list";
//     }

//     const ranges = [];

//     for (const slot of day.slots) {
//       if (!validTime(slot.start_time) || !validTime(slot.end_time)) {
//         return "Invalid slot time";
//       }

//       if (slot.start_time >= slot.end_time) {
//         return "Slot end time must be after start time";
//       }

//       const capacity = Number(slot.capacity);

//       if (
//         !Number.isInteger(capacity) ||
//         capacity < 1 ||
//         capacity > 1000
//       ) {
//         return "Slot capacity must be between 1 and 1000";
//       }

//       ranges.push({
//         start: slot.start_time,
//         end: slot.end_time,
//       });
//     }

//     ranges.sort((a, b) => a.start.localeCompare(b.start));

//     for (let i = 1; i < ranges.length; i++) {
//       if (ranges[i].start < ranges[i - 1].end) {
//         return "Slots cannot overlap";
//       }
//     }
//   }

//   return null;
// }

// export default {
//   async fetch(request, env) {
//     const url = new URL(request.url);
//     const path = url.pathname;
//     // Get authenticated Shopify staff identity
// if (path === "/api/me" && request.method === "GET") {
//   const claims = await verifyShopifyToken(request, env);

//   if (!claims) {
//     return json({
//       success: false,
//       error: "Unauthorized Shopify request",
//     }, 401);
//   }

//   if (!claims.sub) {
//     return json({
//       success: false,
//       error: "Shopify user ID is not present in the ID token",
//     }, 422);
//   }

//   return json({
//     success: true,
//     shopifyUserId: String(claims.sub),
//     shop: new URL(claims.dest).hostname,
//   });
// }

//     if (request.method === "OPTIONS") {
//       return new Response(null, { headers: corsHeaders });
//     }

//     try {
//       // Health check
//       if (path === "/health" && request.method === "GET") {
//         return json({
//           success: true,
//           service: "Alreyada Delivery API",
//           database: "connected",
//         });
//       }

//       // Get governorates
//       if (path === "/api/governorates" && request.method === "GET") {
//         const result = await env.DB.prepare(`
//           SELECT id, code, name_ar, name_en, active
//           FROM governorates
//           WHERE active = 1
//           ORDER BY name_ar ASC
//         `).all();

//         return json({
//           success: true,
//           total: result.results.length,
//           governorates: result.results,
//         });
//       }

//       // Get delivery schedule
//       if (path === "/api/schedule" && request.method === "GET") {
//         const province = url.searchParams.get("province");

//         if (!province) {
//           return json({
//             success: false,
//             error: "Province is required",
//           }, 400);
//         }

//         const governorate = await findGovernorate(env.DB, province);

//         if (!governorate) {
//           return json({
//             success: false,
//             error: "Governorate not found",
//           }, 404);
//         }

//         const result = await env.DB.prepare(`
//           SELECT
//             d.id AS day_id,
//             d.weekday,
//             d.enabled,
//             s.id AS slot_id,
//             s.start_time,
//             s.end_time,
//             s.active AS slot_active,
//             s.capacity
//           FROM delivery_days d
//           LEFT JOIN delivery_slots s
//             ON s.delivery_day_id = d.id
//           WHERE d.governorate_id = ?
//           ORDER BY d.weekday, s.start_time
//         `).bind(governorate.id).all();

//         const daysMap = new Map();

//         for (const row of result.results) {
//           if (!daysMap.has(row.weekday)) {
//             daysMap.set(row.weekday, {
//               weekday: row.weekday,
//               enabled: Boolean(row.enabled),
//               slots: [],
//             });
//           }

//           if (row.slot_id) {
//             daysMap.get(row.weekday).slots.push({
//               id: row.slot_id,
//               start_time: row.start_time,
//               end_time: row.end_time,
//               active: Boolean(row.slot_active),
//               capacity: row.capacity,
//             });
//           }
//         }

//         return json({
//           success: true,
//           governorate,
//           days: Array.from(daysMap.values()),
//         });
//       }

//       // Save any active governorate schedule - authenticated Shopify Admin only
//       if (
//         path === "/api/admin/schedule" &&
//         request.method === "POST"
//       ) {
//         const authenticated = await verifyShopifyToken(request, env);

//         if (!authenticated) {
//           return json({
//             success: false,
//             error: "Unauthorized Shopify request",
//           }, 401);
//         }

//         const body = await request.json();

//         if (!body.province) {
//           return json({
//             success: false,
//             error: "Province code is required",
//           }, 400);
//         }

//         const validationError = validateSchedule(body.days);

//         if (validationError) {
//           return json({
//             success: false,
//             error: validationError,
//           }, 400);
//         }

//         const governorate = await findGovernorate(env.DB, body.province);

//         let existingDays = await env.DB.prepare(`
//           SELECT id, weekday
//           FROM delivery_days
//           WHERE governorate_id = ?
//         `).bind(governorate.id).all();

//         const existingWeekdays = new Set(
//           existingDays.results.map(row => Number(row.weekday))
//         );

//         const missingDays = [];
//         for (let weekday = 0; weekday <= 6; weekday++) {
//           if (!existingWeekdays.has(weekday)) {
//             missingDays.push(
//               env.DB.prepare(`
//                 INSERT INTO delivery_days (governorate_id, weekday, enabled)
//                 VALUES (?, ?, 0)
//               `).bind(governorate.id, weekday)
//             );
//           }
//         }

//         if (missingDays.length) {
//           await env.DB.batch(missingDays);
//         }

//         existingDays = await env.DB.prepare(`
//           SELECT id, weekday
//           FROM delivery_days
//           WHERE governorate_id = ?
//         `).bind(governorate.id).all();

//         const dayIds = new Map(
//           existingDays.results.map(row => [Number(row.weekday), row.id])
//         );

//         if (dayIds.size !== 7) {
//           return json({
//             success: false,
//             error: "Unable to initialize all 7 weekdays for this governorate",
//           }, 500);
//         }

//         const statements = [];

//         for (const day of body.days) {
//           const dayId = dayIds.get(day.weekday);

//           statements.push(
//             env.DB.prepare(`
//               UPDATE delivery_days
//               SET enabled = ?
//               WHERE id = ? AND governorate_id = ?
//             `).bind(
//               day.enabled ? 1 : 0,
//               dayId,
//               governorate.id
//             )
//           );

//           // This pilot has no booking records attached to slots yet.
//           // Existing slots for this weekday are replaced by the submitted schedule.
//           statements.push(
//             env.DB.prepare(`
//               DELETE FROM delivery_slots
//               WHERE delivery_day_id = ?
//             `).bind(dayId)
//           );

//           for (const slot of day.slots) {
//             statements.push(
//               env.DB.prepare(`
//                 INSERT INTO delivery_slots
//                   (delivery_day_id, start_time, end_time, active, capacity)
//                 VALUES (?, ?, ?, ?, ?)
//               `).bind(
//                 dayId,
//                 slot.start_time,
//                 slot.end_time,
//                 slot.active === false ? 0 : 1,
//                 Number(slot.capacity)
//               )
//             );
//           }
//         }

//         await env.DB.batch(statements);

//         return json({
//           success: true,
//           message: `${governorate.name_ar} schedule saved successfully`,
//           governorate,
//         });
//       }

//       if (request.method !== "GET" && request.method !== "POST") {
//         return json({
//           success: false,
//           error: "Method not allowed",
//         }, 405);
//       }

//       return json({
//         success: false,
//         error: "Route not found",
//       }, 404);

//     } catch (error) {
//       console.error("Delivery API error:", error);

//       return json({
//         success: false,
//         error: "Internal server error",
//       }, 500);
//     }
//   },
// };


// const corsHeaders = {
//   "Access-Control-Allow-Origin": "*",
//   "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
//   "Access-Control-Allow-Headers": "Content-Type, Authorization",
// };

// const SHOPIFY_CLIENT_ID = "460e572f3a8fa90fd5a5885e4077c2f5";

// const json = (data, status = 200) =>
//   new Response(JSON.stringify(data, null, 2), {
//     status,
//     headers: {
//       ...corsHeaders,
//       "Content-Type": "application/json; charset=utf-8",
//       "Cache-Control": "no-store",
//     },
//   });

// function normalize(value) {
//   return String(value || "").trim().toLowerCase();
// }


// const SHOPIFY_PROVINCE_ALIASES = {
//   ca: "القاهرة",
//   gz: "الجيزة",
//   alx: "الإسكندرية",
//   gh: "الغربية",
//   dk: "الدقهلية",
// };

// async function findGovernorate(db, value) {
//   const raw = String(value || "").trim();
//   const normalized = normalize(raw);
//   if (!normalized) return null;

//   const knownArabicName = SHOPIFY_PROVINCE_ALIASES[normalized];
//   const candidates = [...new Set([
//     raw,
//     normalized,
//     knownArabicName,
//   ].filter(Boolean))];

//   for (const candidate of candidates) {
//     const candidateNormalized = normalize(candidate);
//     const found = await db.prepare(`
//       SELECT g.id, g.code, g.name_ar, g.name_en
//       FROM governorates g
//       WHERE g.active = 1
//         AND (
//           LOWER(g.code) = ?
//           OR LOWER(g.name_en) = ?
//           OR g.name_ar = ?
//           OR EXISTS (
//             SELECT 1
//             FROM governorate_aliases a
//             WHERE a.governorate_id = g.id
//               AND (LOWER(a.alias) = ? OR a.alias = ?)
//           )
//         )
//       LIMIT 1
//     `).bind(
//       candidateNormalized,
//       candidateNormalized,
//       candidate,
//       candidateNormalized,
//       candidate
//     ).first();

//     if (found) return found;
//   }

//   return null;
// }

// function decodeBase64Url(value) {
//   const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
//   const padded = base64 + "=".repeat((4 - base64.length % 4) % 4);
//   return Uint8Array.from(atob(padded), c => c.charCodeAt(0));
// }

// function decodeJwtPart(value) {
//   return JSON.parse(
//     new TextDecoder().decode(decodeBase64Url(value))
//   );
// }

// async function verifyShopifyToken(request, env) {
//   const authorization = request.headers.get("Authorization") || "";
//   const token = authorization.replace(/^Bearer\s+/i, "").trim();

//   if (!token || !env.SHOPIFY_API_SECRET) {
//     return false;
//   }

//   try {
//     const parts = token.split(".");
//     if (parts.length !== 3) return false;

//     const [encodedHeader, encodedPayload, encodedSignature] = parts;

//     const header = decodeJwtPart(encodedHeader);
//     const claims = decodeJwtPart(encodedPayload);

//     if (header.alg !== "HS256") return false;

//     const key = await crypto.subtle.importKey(
//       "raw",
//       new TextEncoder().encode(env.SHOPIFY_API_SECRET),
//       { name: "HMAC", hash: "SHA-256" },
//       false,
//       ["verify"]
//     );

//     const validSignature = await crypto.subtle.verify(
//       "HMAC",
//       key,
//       decodeBase64Url(encodedSignature),
//       new TextEncoder().encode(`${encodedHeader}.${encodedPayload}`)
//     );

//     if (!validSignature) return false;

//     const now = Math.floor(Date.now() / 1000);

//     if (!claims.exp || claims.exp <= now) return false;
//     if (claims.nbf && claims.nbf > now) return false;

//     const audiences = Array.isArray(claims.aud)
//       ? claims.aud
//       : [claims.aud];

//     if (!audiences.includes(SHOPIFY_CLIENT_ID)) return false;

//     if (!claims.iss || !claims.dest) return false;

//     const issuer = new URL(claims.iss);
//     const destination = new URL(claims.dest);

//     if (
//       issuer.protocol !== "https:" ||
//       destination.protocol !== "https:" ||
//       issuer.hostname !== destination.hostname ||
//       !destination.hostname.endsWith(".myshopify.com") ||
//       !issuer.pathname.endsWith("/admin")
//     ) {
//       return false;
//     }

//     return claims;
//   } catch (error) {
//     console.error("Shopify token verification failed:", error);
//     return false;
//   }
// }

// function validTime(value) {
//   return typeof value === "string" &&
//     /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
// }

// function validateSchedule(days) {
//   if (!Array.isArray(days) || days.length !== 7) {
//     return "Exactly 7 weekdays are required";
//   }

//   const weekdays = new Set();

//   for (const day of days) {
//     if (
//       !Number.isInteger(day.weekday) ||
//       day.weekday < 0 ||
//       day.weekday > 6 ||
//       weekdays.has(day.weekday)
//     ) {
//       return "Invalid or duplicated weekday";
//     }

//     weekdays.add(day.weekday);

//     if (typeof day.enabled !== "boolean") {
//       return "Invalid weekday enabled value";
//     }

//     if (!Array.isArray(day.slots)) {
//       return "Invalid slots list";
//     }

//     const ranges = [];

//     for (const slot of day.slots) {
//       if (!validTime(slot.start_time) || !validTime(slot.end_time)) {
//         return "Invalid slot time";
//       }

//       if (slot.start_time >= slot.end_time) {
//         return "Slot end time must be after start time";
//       }

//       const capacity = Number(slot.capacity);

//       if (
//         !Number.isInteger(capacity) ||
//         capacity < 1 ||
//         capacity > 1000
//       ) {
//         return "Slot capacity must be between 1 and 1000";
//       }

//       ranges.push({
//         start: slot.start_time,
//         end: slot.end_time,
//       });
//     }

//     ranges.sort((a, b) => a.start.localeCompare(b.start));

//     for (let i = 1; i < ranges.length; i++) {
//       if (ranges[i].start < ranges[i - 1].end) {
//         return "Slots cannot overlap";
//       }
//     }
//   }

//   return null;
// }

// export default {
//   async fetch(request, env) {
//     const url = new URL(request.url);
//     const path = url.pathname;
//     // Get authenticated Shopify staff identity
// if (path === "/api/me" && request.method === "GET") {
//   const claims = await verifyShopifyToken(request, env);

//   if (!claims) {
//     return json({
//       success: false,
//       error: "Unauthorized Shopify request",
//     }, 401);
//   }

//   if (!claims.sub) {
//     return json({
//       success: false,
//       error: "Shopify user ID is not present in the ID token",
//     }, 422);
//   }

//   return json({
//     success: true,
//     shopifyUserId: String(claims.sub),
//     shop: new URL(claims.dest).hostname,
//   });
// }

//     if (request.method === "OPTIONS") {
//       return new Response(null, { headers: corsHeaders });
//     }

//     try {
//       // Health check
//       if (path === "/health" && request.method === "GET") {
//         return json({
//           success: true,
//           service: "Alreyada Delivery API",
//           database: "connected",
//         });
//       }

//       // Get governorates
//       if (path === "/api/governorates" && request.method === "GET") {
//         const result = await env.DB.prepare(`
//           SELECT id, code, name_ar, name_en, active
//           FROM governorates
//           WHERE active = 1
//           ORDER BY name_ar ASC
//         `).all();

//         return json({
//           success: true,
//           total: result.results.length,
//           governorates: result.results,
//         });
//       }

//       // Get delivery schedule
//       if (path === "/api/schedule" && request.method === "GET") {
//         const province = url.searchParams.get("province");

//         if (!province) {
//           return json({
//             success: false,
//             error: "Province is required",
//           }, 400);
//         }

//         const governorate = await findGovernorate(env.DB, province);

//         if (!governorate) {
//           return json({
//             success: false,
//             error: "Governorate not found",
//           }, 404);
//         }

//         const result = await env.DB.prepare(`
//           SELECT
//             d.id AS day_id,
//             d.weekday,
//             d.enabled,
//             s.id AS slot_id,
//             s.start_time,
//             s.end_time,
//             s.active AS slot_active,
//             s.capacity
//           FROM delivery_days d
//           LEFT JOIN delivery_slots s
//             ON s.delivery_day_id = d.id
//           WHERE d.governorate_id = ?
//           ORDER BY d.weekday, s.start_time
//         `).bind(governorate.id).all();

//         const daysMap = new Map();

//         for (const row of result.results) {
//           if (!daysMap.has(row.weekday)) {
//             daysMap.set(row.weekday, {
//               weekday: row.weekday,
//               enabled: Boolean(row.enabled),
//               slots: [],
//             });
//           }

//           if (row.slot_id) {
//             daysMap.get(row.weekday).slots.push({
//               id: row.slot_id,
//               start_time: row.start_time,
//               end_time: row.end_time,
//               active: Boolean(row.slot_active),
//               capacity: row.capacity,
//             });
//           }
//         }

//         return json({
//           success: true,
//           governorate,
//           days: Array.from(daysMap.values()),
//         });
//       }

//       // Save any active governorate schedule - authenticated Shopify Admin only
//       if (
//         path === "/api/admin/schedule" &&
//         request.method === "POST"
//       ) {
//         const authenticated = await verifyShopifyToken(request, env);

//         if (!authenticated) {
//           return json({
//             success: false,
//             error: "Unauthorized Shopify request",
//           }, 401);
//         }

//         const body = await request.json();

//         if (!body.province) {
//           return json({
//             success: false,
//             error: "Province code is required",
//           }, 400);
//         }

//         const validationError = validateSchedule(body.days);

//         if (validationError) {
//           return json({
//             success: false,
//             error: validationError,
//           }, 400);
//         }

//         const governorate = await findGovernorate(env.DB, body.province);

//         let existingDays = await env.DB.prepare(`
//           SELECT id, weekday
//           FROM delivery_days
//           WHERE governorate_id = ?
//         `).bind(governorate.id).all();

//         const existingWeekdays = new Set(
//           existingDays.results.map(row => Number(row.weekday))
//         );

//         const missingDays = [];
//         for (let weekday = 0; weekday <= 6; weekday++) {
//           if (!existingWeekdays.has(weekday)) {
//             missingDays.push(
//               env.DB.prepare(`
//                 INSERT INTO delivery_days (governorate_id, weekday, enabled)
//                 VALUES (?, ?, 0)
//               `).bind(governorate.id, weekday)
//             );
//           }
//         }

//         if (missingDays.length) {
//           await env.DB.batch(missingDays);
//         }

//         existingDays = await env.DB.prepare(`
//           SELECT id, weekday
//           FROM delivery_days
//           WHERE governorate_id = ?
//         `).bind(governorate.id).all();

//         const dayIds = new Map(
//           existingDays.results.map(row => [Number(row.weekday), row.id])
//         );

//         if (dayIds.size !== 7) {
//           return json({
//             success: false,
//             error: "Unable to initialize all 7 weekdays for this governorate",
//           }, 500);
//         }

//         const statements = [];

//         for (const day of body.days) {
//           const dayId = dayIds.get(day.weekday);

//           statements.push(
//             env.DB.prepare(`
//               UPDATE delivery_days
//               SET enabled = ?
//               WHERE id = ? AND governorate_id = ?
//             `).bind(
//               day.enabled ? 1 : 0,
//               dayId,
//               governorate.id
//             )
//           );

//           // This pilot has no booking records attached to slots yet.
//           // Existing slots for this weekday are replaced by the submitted schedule.
//           statements.push(
//             env.DB.prepare(`
//               DELETE FROM delivery_slots
//               WHERE delivery_day_id = ?
//             `).bind(dayId)
//           );

//           for (const slot of day.slots) {
//             statements.push(
//               env.DB.prepare(`
//                 INSERT INTO delivery_slots
//                   (delivery_day_id, start_time, end_time, active, capacity)
//                 VALUES (?, ?, ?, ?, ?)
//               `).bind(
//                 dayId,
//                 slot.start_time,
//                 slot.end_time,
//                 slot.active === false ? 0 : 1,
//                 Number(slot.capacity)
//               )
//             );
//           }
//         }

//         await env.DB.batch(statements);

//         return json({
//           success: true,
//           message: `${governorate.name_ar} schedule saved successfully`,
//           governorate,
//         });
//       }

//       if (request.method !== "GET" && request.method !== "POST") {
//         return json({
//           success: false,
//           error: "Method not allowed",
//         }, 405);
//       }

//       return json({
//         success: false,
//         error: "Route not found",
//       }, 404);

//     } catch (error) {
//       console.error("Delivery API error:", error);

//       return json({
//         success: false,
//         error: "Internal server error",
//       }, 500);
//     }
//   },
// };


const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

// Shopify client ID: read from the environment (wrangler.jsonc vars) through
// shopifyClientId(env). Production keeps 460e572f…; staging must use its own.

const json = (data, status = 200) =>
  new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });

function normalize(value) {
  return String(value || "").trim().toLowerCase();
}

const SHOPIFY_PROVINCE_ALIASES = {
  ca: "القاهرة",
  gz: "الجيزة",
  alx: "الإسكندرية",
  gh: "الغربية",
  dk: "الدقهلية",
};

async function findGovernorate(db, value) {
  const raw = String(value || "").trim();
  const normalized = normalize(raw);
  if (!normalized) return null;

  const knownArabicName = SHOPIFY_PROVINCE_ALIASES[normalized];
  const candidates = [...new Set([raw, normalized, knownArabicName].filter(Boolean))];

  for (const candidate of candidates) {
    const candidateNormalized = normalize(candidate);
    const found = await db.prepare(`
      SELECT g.id, g.code, g.name_ar, g.name_en
      FROM governorates g
      WHERE g.active = 1
        AND (
          LOWER(g.code) = ?
          OR LOWER(g.name_en) = ?
          OR g.name_ar = ?
          OR EXISTS (
            SELECT 1
            FROM governorate_aliases a
            WHERE a.governorate_id = g.id
              AND (LOWER(a.alias) = ? OR a.alias = ?)
          )
        )
      LIMIT 1
    `).bind(
      candidateNormalized,
      candidateNormalized,
      candidate,
      candidateNormalized,
      candidate
    ).first();

    if (found) return found;
  }

  return null;
}

function decodeBase64Url(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - base64.length % 4) % 4);
  return Uint8Array.from(atob(padded), c => c.charCodeAt(0));
}

function decodeJwtPart(value) {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(value)));
}

async function verifyShopifyToken(request, env) {
  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.replace(/^Bearer\s+/i, "").trim();

  if (!token || !env.SHOPIFY_API_SECRET) return null;

  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;

    const [encodedHeader, encodedPayload, encodedSignature] = parts;
    const header = decodeJwtPart(encodedHeader);
    const claims = decodeJwtPart(encodedPayload);

    if (header.alg !== "HS256") return null;

    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(env.SHOPIFY_API_SECRET),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );

    const validSignature = await crypto.subtle.verify(
      "HMAC",
      key,
      decodeBase64Url(encodedSignature),
      new TextEncoder().encode(`${encodedHeader}.${encodedPayload}`)
    );

    if (!validSignature) return null;

    const now = Math.floor(Date.now() / 1000);
    if (!claims.exp || claims.exp <= now) return null;
    if (claims.nbf && claims.nbf > now) return null;

    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    const clientId = shopifyClientId(env);
    if (!clientId || !audiences.includes(clientId)) return null;
    if (!claims.iss || !claims.dest || !claims.sub) return null;

    const issuer = new URL(claims.iss);
    const destination = new URL(claims.dest);

    if (
      issuer.protocol !== "https:" ||
      destination.protocol !== "https:" ||
      issuer.hostname !== destination.hostname ||
      !destination.hostname.endsWith(".myshopify.com") ||
      !issuer.pathname.endsWith("/admin")
    ) {
      return null;
    }

    return claims;
  } catch (error) {
    console.error("Shopify token verification failed:", error);
    return null;
  }
}

async function getEmployee(request, env) {
  const claims = await verifyShopifyToken(request, env);
  if (!claims) return { error: "unauthorized" };

  const shop = new URL(claims.dest).hostname.toLowerCase();
  const shopifyUserId = String(claims.sub);

  const employeeQuery = `
    SELECT
      e.id,
      e.shop_domain,
      e.shopify_user_id,
      e.display_name,
      e.email,
      e.status,
      e.branch_location_id,
      e.last_seen_at,
      r.code AS role_code,
      r.name_ar AS role_name_ar,
      r.name_en AS role_name_en
    FROM employees e
    LEFT JOIN roles r ON r.id = e.role_id
    WHERE e.shop_domain = ? AND e.shopify_user_id = ?
    LIMIT 1
  `;

  let employee = await env.DB.prepare(employeeQuery).bind(shop, shopifyUserId).first();

  // Register first-time employees as pending (only when not already known).
  if (!employee) {
    await env.DB.prepare(`
      INSERT OR IGNORE INTO employees
        (shop_domain, shopify_user_id, status)
      VALUES (?, ?, 'pending')
    `).bind(shop, shopifyUserId).run();
    employee = await env.DB.prepare(employeeQuery).bind(shop, shopifyUserId).first();
  }

  if (!employee) return { error: "employee_not_found" };

  if (employee.status === "active") {
    await env.DB.prepare(`
      UPDATE employees
      SET last_seen_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).bind(employee.id).run();
  }

  return { claims, employee };
}

async function hasPermission(db, employeeId, permissionCode) {
  const row = await db.prepare(`
    SELECT 1 AS allowed
    FROM employees e
    JOIN role_permissions rp ON rp.role_id = e.role_id
    JOIN permissions p ON p.id = rp.permission_id
    WHERE e.id = ?
      AND e.status = 'active'
      AND p.code = ?
    LIMIT 1
  `).bind(employeeId, permissionCode).first();

  return Boolean(row);
}

async function requirePermission(request, env, permissionCode) {
  const auth = await getEmployee(request, env);

  if (auth.error) {
    return {
      response: json({
        success: false,
        error: "Unauthorized Shopify request"
      }, 401)
    };
  }

  if (auth.employee.status !== "active") {
    return {
      response: json({
        success: false,
        error: "Employee account is pending activation",
        status: auth.employee.status
      }, 403)
    };
  }

  const allowed = await hasPermission(
    env.DB,
    auth.employee.id,
    permissionCode
  );

  if (!allowed) {
    // Server rule 8: every refused action is logged with its actor.
    const url = new URL(request.url);
    await logRefusal(env.DB, auth, {
      entityType: "permission",
      entityId: permissionCode,
      metadata: { method: request.method, path: url.pathname },
    });
    return {
      response: json({
        success: false,
        error: "Forbidden: insufficient permission"
      }, 403)
    };
  }

  return auth;
}

// Require a valid Shopify session and an active employee account.
// This check does not require a specific role or permission.
async function requireActiveEmployee(request, env) {
  const auth = await getEmployee(request, env);

  if (auth.error) {
    return {
      response: json({
        success: false,
        error: "Unauthorized Shopify request"
      }, 401)
    };
  }

  if (auth.employee.status !== "active") {
    return {
      response: json({
        success: false,
        error: "Employee account must be active",
        status: auth.employee.status
      }, 403)
    };
  }

  return auth;
}

// Refused-action log (server rule 8), with P0 audit findings 2 and 3:
// - one row per distinct refusal (actor + what was refused + path + reason);
// - the same refusal repeated within REFUSAL_WINDOW_SECONDS (a UI retry loop)
//   increments "repeats" on the existing row instead of adding rows;
// - logging never changes the response.
const REFUSAL_WINDOW_SECONDS = 60;
async function logRefusal(db, auth, { entityType, entityId, metadata = {} }) {
  try {
    const shop = auth.employee.shop_domain;
    const actorId = auth.employee.id;
    const recent = await db.prepare(`
      SELECT id FROM activity_logs
      WHERE actor_employee_id = ? AND action = 'permission.rejected'
        AND created_at >= datetime('now', ?)
        AND shop_domain = ? AND COALESCE(entity_type, '') = ? AND COALESCE(entity_id, '') = ?
        AND COALESCE(json_extract(metadata_json, '$.path'), '') = ?
        AND COALESCE(json_extract(metadata_json, '$.method'), '') = ?
        AND COALESCE(json_extract(metadata_json, '$.reason'), '') = ?
      ORDER BY id DESC LIMIT 1
    `).bind(
      actorId, `-${REFUSAL_WINDOW_SECONDS} seconds`, shop, entityType || "", String(entityId ?? ""),
      String(metadata.path || ""), String(metadata.method || ""), String(metadata.reason || "")
    ).first();
    if (recent) {
      await db.prepare(`
        UPDATE activity_logs
        SET metadata_json = json_set(COALESCE(metadata_json, '{}'), '$.repeats',
              COALESCE(json_extract(metadata_json, '$.repeats'), 0) + 1,
              '$.last_repeat_at', datetime('now'))
        WHERE id = ?
      `).bind(recent.id).run();
      return "repeat";
    }
    await logActivity(db, {
      shop, actorId, action: "permission.rejected", entityType, entityId, metadata,
    });
    return "logged";
  } catch {
    return "skipped";
  }
}

async function logActivity(db, {
  shop,
  actorId,
  action,
  entityType = null,
  entityId = null,
  before = null,
  after = null,
  metadata = null,
}) {
  await db.prepare(`
    INSERT INTO activity_logs
      (shop_domain, actor_employee_id, action, entity_type, entity_id,
       before_json, after_json, metadata_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    shop,
    actorId,
    action,
    entityType,
    entityId === null ? null : String(entityId),
    before === null ? null : JSON.stringify(before),
    after === null ? null : JSON.stringify(after),
    metadata === null ? null : JSON.stringify(metadata)
  ).run();
}

function validTime(value) {
  return typeof value === "string" &&
    /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function validateSchedule(days) {
  if (!Array.isArray(days) || days.length !== 7) {
    return "Exactly 7 weekdays are required";
  }

  const weekdays = new Set();

  for (const day of days) {
    if (
      !Number.isInteger(day.weekday) ||
      day.weekday < 0 ||
      day.weekday > 6 ||
      weekdays.has(day.weekday)
    ) {
      return "Invalid or duplicated weekday";
    }

    weekdays.add(day.weekday);

    if (typeof day.enabled !== "boolean") {
      return "Invalid weekday enabled value";
    }

    if (!Array.isArray(day.slots)) {
      return "Invalid slots list";
    }

    const ranges = [];

    for (const slot of day.slots) {
      if (
        !validTime(slot.start_time) ||
        !validTime(slot.end_time)
      ) {
        return "Invalid slot time";
      }

      if (slot.start_time >= slot.end_time) {
        return "Slot end time must be after start time";
      }

      const capacity = Number(slot.capacity);

      if (
        !Number.isInteger(capacity) ||
        capacity < 1 ||
        capacity > 1000
      ) {
        return "Slot capacity must be between 1 and 1000";
      }

      ranges.push({
        start: slot.start_time,
        end: slot.end_time,
      });
    }

    ranges.sort((a, b) => a.start.localeCompare(b.start));

    for (let i = 1; i < ranges.length; i++) {
      if (ranges[i].start < ranges[i - 1].end) {
        return "Slots cannot overlap";
      }
    }
  }

  return null;
}



async function handleEmployeeAdmin(request, env, auth) {
  const path = new URL(request.url).pathname;

  // List all employees belonging to this Shopify store.
  if (
    path === "/api/admin/employees" &&
    request.method === "GET"
  ) {
    const result = await env.DB.prepare(`
      SELECT
        e.id,
        e.shopify_user_id,
        e.display_name,
        e.email,
        e.status,
        e.branch_location_id,
        e.created_at,
        e.last_seen_at,
        r.code AS role_code,
        r.name_ar AS role_name_ar,
        r.name_en AS role_name_en
      FROM employees e
      LEFT JOIN roles r ON r.id = e.role_id
      WHERE e.shop_domain = ?
      ORDER BY e.created_at DESC
    `).bind(auth.employee.shop_domain).all();

    return json({
      success: true,
      employees: result.results
    });
  }

  // Activate, suspend, or change employee role.
  if (
    path === "/api/admin/employees" &&
    request.method === "POST"
  ) {
    const body = await request.json();

    const employeeId = Number(body.employeeId);
    const action = String(body.action || "");

    if (!Number.isInteger(employeeId) || employeeId < 1) {
      return json({
        success: false,
        error: "Valid employeeId is required"
      }, 400);
    }

    const target = await env.DB.prepare(`
      SELECT e.*, r.code AS role_code
      FROM employees e
      LEFT JOIN roles r ON r.id = e.role_id
      WHERE e.id = ? AND e.shop_domain = ?
      LIMIT 1
    `).bind(
      employeeId,
      auth.employee.shop_domain
    ).first();

    if (!target) {
      return json({
        success: false,
        error: "Employee not found"
      }, 404);
    }

    // Admins may rename themselves; status/role/branch changes on yourself stay blocked.
    if (Number(target.id) === Number(auth.employee.id) && action !== "set_name") {
      return json({
        success: false,
        error: "You cannot manage your own account"
      }, 400);
    }

    if (action === "activate") {
      const roleCode = String(body.roleCode || "sales");

      const role = await env.DB.prepare(`
        SELECT id, code
        FROM roles
        WHERE code = ?
        LIMIT 1
      `).bind(roleCode).first();

      if (!role) {
        return json({
          success: false,
          error: "Unknown roleCode"
        }, 400);
      }

      await env.DB.prepare(`
        UPDATE employees
        SET
          status = 'active',
          role_id = ?,
          activated_by = ?,
          activated_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND shop_domain = ?
      `).bind(
        role.id,
        auth.employee.id,
        employeeId,
        auth.employee.shop_domain
      ).run();

    } else if (action === "suspend") {
      if (target.role_code === "admin") {
        const admins = await env.DB.prepare(`
          SELECT COUNT(*) AS total
          FROM employees e
          JOIN roles r ON r.id = e.role_id
          WHERE
            e.shop_domain = ?
            AND e.status = 'active'
            AND r.code = 'admin'
        `).bind(auth.employee.shop_domain).first();

        if (Number(admins?.total || 0) <= 1) {
          return json({
            success: false,
            error: "Cannot suspend the last active Admin"
          }, 409);
        }
      }

      await env.DB.prepare(`
        UPDATE employees
        SET
          status = 'suspended',
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND shop_domain = ?
      `).bind(
        employeeId,
        auth.employee.shop_domain
      ).run();

    } else if (action === "set_role") {
      const roleCode = String(body.roleCode || "");

      const role = await env.DB.prepare(`
        SELECT id, code
        FROM roles
        WHERE code = ?
        LIMIT 1
      `).bind(roleCode).first();

      if (!role) {
        return json({
          success: false,
          error: "Unknown roleCode"
        }, 400);
      }

      if (
        target.role_code === "admin" &&
        role.code !== "admin"
      ) {
        const admins = await env.DB.prepare(`
          SELECT COUNT(*) AS total
          FROM employees e
          JOIN roles r ON r.id = e.role_id
          WHERE
            e.shop_domain = ?
            AND e.status = 'active'
            AND r.code = 'admin'
        `).bind(auth.employee.shop_domain).first();

        if (Number(admins?.total || 0) <= 1) {
          return json({
            success: false,
            error: "Cannot demote the last active Admin"
          }, 409);
        }
      }

      await env.DB.prepare(`
        UPDATE employees
        SET
          role_id = ?,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND shop_domain = ?
      `).bind(
        role.id,
        employeeId,
        auth.employee.shop_domain
      ).run();

    } else if (action === "set_name") {
      const displayName = String(body.displayName || "").trim().slice(0, 120);
      if (!displayName) {
        return json({ success: false, error: "A display name is required" }, 400);
      }
      await env.DB.prepare(`
        UPDATE employees SET display_name = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND shop_domain = ?
      `).bind(displayName, employeeId, auth.employee.shop_domain).run();

    } else if (action === "set_branch") {
      const locationId = body.locationId == null || body.locationId === "" ? null : String(body.locationId);
      if (locationId !== null) {
        const branch = await env.DB.prepare(`
          SELECT pickup_enabled, shopify_status FROM branch_settings WHERE shop_domain = ? AND location_id = ?
        `).bind(auth.employee.shop_domain, locationId).first();
        if (!branch) {
          return json({ success: false, error: "Unknown branch. Sync Shopify locations in Settings first." }, 400);
        }
        // Only enabled branches that Shopify still lists as active can be assigned.
        if (Number(branch.pickup_enabled) !== 1 || (branch.shopify_status && branch.shopify_status !== "active")) {
          return json({ success: false, error: "This branch is disabled. Enable it in Settings first." }, 400);
        }
      }
      await env.DB.prepare(`
        UPDATE employees SET branch_location_id = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND shop_domain = ?
      `).bind(locationId, employeeId, auth.employee.shop_domain).run();

    } else {
      return json({
        success: false,
        error: "action must be activate, suspend, set_role, set_name or set_branch"
      }, 400);
    }

    const updated = await env.DB.prepare(`
      SELECT
        e.id,
        e.shopify_user_id,
        e.display_name,
        e.status,
        e.branch_location_id,
        r.code AS role_code
      FROM employees e
      LEFT JOIN roles r ON r.id = e.role_id
      WHERE e.id = ?
    `).bind(employeeId).first();

    await logActivity(env.DB, {
      shop: auth.employee.shop_domain,
      actorId: auth.employee.id,
      action: `employee.${action}`,
      entityType: "employee",
      entityId: employeeId,
      before: {
        status: target.status,
        role_code: target.role_code,
        display_name: target.display_name,
        branch_location_id: target.branch_location_id
      },
      after: updated
    });

    return json({
      success: true,
      employee: updated
    });
  }

  return json({
    success: false,
    error: "Route not found"
  }, 404);
}


// -----------------------------------------------------------------------------
// Shopify expiring offline access tokens (Token Exchange + Refresh)
// Tokens are encrypted at rest with AES-256-GCM. Never return token values.
// -----------------------------------------------------------------------------

const TOKEN_EXCHANGE_GRANT = "urn:ietf:params:oauth:grant-type:token-exchange";
const ID_TOKEN_TYPE = "urn:ietf:params:oauth:token-type:id_token";
const OFFLINE_TOKEN_TYPE = "urn:shopify:params:oauth:token-type:offline-access-token";

function bytesToBase64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function base64ToBytes(value) {
  const binary = atob(value);
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}

async function getTokenEncryptionKey(env) {
  if (!env.TOKEN_ENCRYPTION_KEY) {
    throw new Error("TOKEN_ENCRYPTION_KEY is not configured");
  }

  let raw;
  try {
    raw = base64ToBytes(env.TOKEN_ENCRYPTION_KEY.trim());
  } catch {
    throw new Error("TOKEN_ENCRYPTION_KEY must be valid Base64");
  }

  if (raw.length !== 32) {
    throw new Error("TOKEN_ENCRYPTION_KEY must decode to exactly 32 bytes");
  }

  return crypto.subtle.importKey(
    "raw",
    raw,
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"]
  );
}

async function encryptShopifySecret(value, env) {
  const key = await getTokenEncryptionKey(env);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(value)
  );

  return {
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
    iv: bytesToBase64(iv),
  };
}

async function decryptShopifySecret(ciphertext, iv, env) {
  const key = await getTokenEncryptionKey(env);
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64ToBytes(iv) },
    key,
    base64ToBytes(ciphertext)
  );
  return new TextDecoder().decode(decrypted);
}

function shopifyTokenExpiry(seconds, fieldName) {
  const value = Number(seconds);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`Shopify token response is missing a valid ${fieldName}`);
  }
  return new Date(Date.now() + value * 1000).toISOString();
}

async function persistShopifyTokenPair(db, shop, tokenResponse, env) {
  if (
    !tokenResponse?.access_token ||
    !tokenResponse?.refresh_token ||
    !tokenResponse?.expires_in ||
    !tokenResponse?.refresh_token_expires_in
  ) {
    throw new Error("Shopify did not return a complete expiring offline token pair");
  }

  const [access, refresh] = await Promise.all([
    encryptShopifySecret(tokenResponse.access_token, env),
    encryptShopifySecret(tokenResponse.refresh_token, env),
  ]);

  const accessExpiresAt = shopifyTokenExpiry(tokenResponse.expires_in, "expires_in");
  const refreshExpiresAt = shopifyTokenExpiry(
    tokenResponse.refresh_token_expires_in,
    "refresh_token_expires_in"
  );

  // One D1 statement stores the newly rotated pair together.
  await db.prepare(`
    INSERT INTO shopify_tokens (
      shop_domain,
      access_token_ciphertext,
      access_token_iv,
      refresh_token_ciphertext,
      refresh_token_iv,
      access_token_expires_at,
      refresh_token_expires_at,
      scope,
      updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(shop_domain) DO UPDATE SET
      access_token_ciphertext = excluded.access_token_ciphertext,
      access_token_iv = excluded.access_token_iv,
      refresh_token_ciphertext = excluded.refresh_token_ciphertext,
      refresh_token_iv = excluded.refresh_token_iv,
      access_token_expires_at = excluded.access_token_expires_at,
      refresh_token_expires_at = excluded.refresh_token_expires_at,
      scope = excluded.scope,
      updated_at = CURRENT_TIMESTAMP
  `).bind(
    shop,
    access.ciphertext,
    access.iv,
    refresh.ciphertext,
    refresh.iv,
    accessExpiresAt,
    refreshExpiresAt,
    typeof tokenResponse.scope === "string" ? tokenResponse.scope : null
  ).run();
}

// Token exchange and refresh must use this environment's own Shopify app; staging
// configured with the production client ID gets an error, never a Shopify call.
function requireShopifyClientId(env) {
  const id = shopifyClientId(env);
  if (!id) throw new Error("Shopify client ID is not configured for this environment");
  return id;
}

async function exchangeShopifyIdToken(idToken, shop, env) {
  const form = new URLSearchParams({
    client_id: requireShopifyClientId(env),
    client_secret: env.SHOPIFY_API_SECRET,
    grant_type: TOKEN_EXCHANGE_GRANT,
    subject_token: idToken,
    subject_token_type: ID_TOKEN_TYPE,
    requested_token_type: OFFLINE_TOKEN_TYPE,
    expiring: "1",
  });

  const response = await fetch(`https://${shop}/admin/oauth/access_token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "Accept": "application/json",
    },
    body: form,
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.error("Shopify token exchange failed", {
      shop,
      status: response.status,
      error: payload?.error || "unknown_error",
    });
    const error = new Error("Shopify token exchange was rejected");
    error.status = response.status;
    throw error;
  }

  return payload;
}

// Online token exchange used ONLY to read the signed-in staff member's identity
// (associated_user). The online token is never stored, returned or logged.
async function captureEmployeeIdentity(request, env, claims, shop) {
  const employee = await env.DB.prepare(`
    SELECT id, display_name, email FROM employees WHERE shop_domain = ? AND shopify_user_id = ?
  `).bind(shop, String(claims.sub)).first();
  if (!employee || (employee.display_name && employee.email)) return;

  const idToken = request.headers.get("Authorization").replace(/^Bearer\s+/i, "").trim();
  const response = await fetch(`https://${shop}/admin/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json" },
    body: new URLSearchParams({
      client_id: requireShopifyClientId(env),
      client_secret: env.SHOPIFY_API_SECRET,
      grant_type: TOKEN_EXCHANGE_GRANT,
      subject_token: idToken,
      subject_token_type: ID_TOKEN_TYPE,
      requested_token_type: "urn:shopify:params:oauth:token-type:online-access-token",
    }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`online token exchange ${response.status}`);
  const user = payload.associated_user || {};
  if (String(user.id || "") && String(user.id) !== String(claims.sub)) return;

  const name = [user.first_name, user.last_name].map(v => String(v || "").trim()).filter(Boolean).join(" ").slice(0, 120) || null;
  const email = user.email && user.email_verified !== false ? String(user.email).trim().slice(0, 200) : null;

  await env.DB.prepare(`
    UPDATE employees
    SET display_name = CASE WHEN display_name IS NULL OR TRIM(display_name) = '' THEN ? ELSE display_name END,
        email = CASE WHEN email IS NULL OR TRIM(email) = '' THEN ? ELSE email END,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).bind(name, email, employee.id).run();
}

async function refreshShopifyOfflineToken(shop, env) {
  const current = await env.DB.prepare(`
    SELECT
      access_token_ciphertext,
      access_token_iv,
      refresh_token_ciphertext,
      refresh_token_iv,
      access_token_expires_at,
      refresh_token_expires_at,
      scope
    FROM shopify_tokens
    WHERE shop_domain = ?
    LIMIT 1
  `).bind(shop).first();

  if (!current) throw new Error(`No Shopify offline token is stored for ${shop}`);

  const now = Date.now();
  const accessExpiry = Date.parse(current.access_token_expires_at);
  const refreshExpiry = Date.parse(current.refresh_token_expires_at);

  // Keep a 5-minute safety margin for the Admin API request.
  if (Number.isFinite(accessExpiry) && accessExpiry > now + 5 * 60 * 1000) {
    return decryptShopifySecret(
      current.access_token_ciphertext,
      current.access_token_iv,
      env
    );
  }

  if (!Number.isFinite(refreshExpiry) || refreshExpiry <= now) {
    throw new Error(`Shopify refresh token expired for ${shop}; reopen the embedded app`);
  }

  const oldRefreshToken = await decryptShopifySecret(
    current.refresh_token_ciphertext,
    current.refresh_token_iv,
    env
  );

  const form = new URLSearchParams({
    client_id: requireShopifyClientId(env),
    client_secret: env.SHOPIFY_API_SECRET,
    grant_type: "refresh_token",
    refresh_token: oldRefreshToken,
  });

  const response = await fetch(`https://${shop}/admin/oauth/access_token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "Accept": "application/json",
    },
    body: form,
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.error("Shopify offline token refresh failed", {
      shop,
      status: response.status,
      error: payload?.error || "unknown_error",
    });
    const error = new Error("Shopify offline token refresh failed; reopen the embedded app if the refresh token is invalid");
    error.status = response.status;
    throw error;
  }

  // Prepare the rotated pair, then compare-and-swap against the refresh token
  // we actually used. If another request won the race, use its stored pair.
  if (
    !payload?.access_token ||
    !payload?.refresh_token ||
    !payload?.expires_in ||
    !payload?.refresh_token_expires_in
  ) {
    throw new Error("Shopify refresh response did not contain a complete token pair");
  }

  const [access, refresh] = await Promise.all([
    encryptShopifySecret(payload.access_token, env),
    encryptShopifySecret(payload.refresh_token, env),
  ]);
  const accessExpiresAt = shopifyTokenExpiry(payload.expires_in, "expires_in");
  const refreshExpiresAt = shopifyTokenExpiry(
    payload.refresh_token_expires_in,
    "refresh_token_expires_in"
  );

  const update = await env.DB.prepare(`
    UPDATE shopify_tokens
    SET
      access_token_ciphertext = ?,
      access_token_iv = ?,
      refresh_token_ciphertext = ?,
      refresh_token_iv = ?,
      access_token_expires_at = ?,
      refresh_token_expires_at = ?,
      scope = ?,
      updated_at = CURRENT_TIMESTAMP
    WHERE shop_domain = ?
      AND refresh_token_ciphertext = ?
      AND refresh_token_iv = ?
  `).bind(
    access.ciphertext,
    access.iv,
    refresh.ciphertext,
    refresh.iv,
    accessExpiresAt,
    refreshExpiresAt,
    typeof payload.scope === "string" ? payload.scope : current.scope,
    shop,
    current.refresh_token_ciphertext,
    current.refresh_token_iv
  ).run();

  if (Number(update.meta?.changes || 0) === 1) {
    return payload.access_token;
  }

  // Another request updated the row while this refresh was in flight.
  const winner = await env.DB.prepare(`
    SELECT access_token_ciphertext, access_token_iv, access_token_expires_at
    FROM shopify_tokens
    WHERE shop_domain = ?
    LIMIT 1
  `).bind(shop).first();

  if (winner && Date.parse(winner.access_token_expires_at) > Date.now()) {
    return decryptShopifySecret(
      winner.access_token_ciphertext,
      winner.access_token_iv,
      env
    );
  }

  throw new Error(`Concurrent Shopify token refresh did not produce a usable token for ${shop}`);
}

// Returns a usable offline token to trusted server-side Worker handlers.
// Do not expose this helper or its result to browser responses/logs.
async function getShopifyAccessToken(shop, env) {
  const normalizedShop = String(shop || "").trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(normalizedShop)) {
    throw new Error("Invalid Shopify shop domain");
  }
  if (!env.SHOPIFY_API_SECRET) throw new Error("SHOPIFY_API_SECRET is not configured");
  return refreshShopifyOfflineToken(normalizedShop, env);
}

// Read-only Shopify Admin API connectivity check.
// The access token is used only inside the Worker and is never returned or logged.
async function testShopifyAdminConnection(shop, env) {
  const accessToken = await getShopifyAccessToken(shop, env);
  const response = await fetch(`https://${shop}/admin/api/2026-07/graphql.json`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Shopify-Access-Token": accessToken,
    },
    body: JSON.stringify({
      query: `query WorkerConnectionTest {
        shop {
          name
          myshopifyDomain
        }
      }`,
    }),
  });

  const payload = await response.json().catch(() => ({}));

  if (!response.ok || payload.errors?.length || !payload.data?.shop) {
    // Do not log the request headers, access token, or raw response body.
    console.error("Shopify Admin API connection test failed", {
      shop,
      status: response.status,
      hasGraphQLErrors: Boolean(payload.errors?.length),
    });
    const error = new Error("Shopify Admin API connection test failed");
    error.status = response.status || 502;
    throw error;
  }

  return {
    name: payload.data.shop.name,
    myshopifyDomain: payload.data.shop.myshopifyDomain,
  };
}

const ORDERS_QUERY = `#graphql
  query GetOrders(
    $first: Int!
    $after: String
    $query: String
  ) {
    orders(
      first: $first
      after: $after
      sortKey: CREATED_AT
      reverse: true
      query: $query
    ) {
      pageInfo {
        hasNextPage
        hasPreviousPage
        endCursor
      }
      nodes {
        id
        name
        createdAt
        sourceName
        email
        phone
        displayFinancialStatus
        displayFulfillmentStatus
        totalPriceSet {
          shopMoney {
            amount
            currencyCode
          }
        }
        shippingAddress {
          name
          address1
          address2
          city
          province
          zip
          phone
        }
        lineItems(first: 10) {
          nodes {
            title
            quantity
            sku
          }
        }
      }
    }
  }
`;

// Same order fields as ORDERS_QUERY, loaded by ID for D1-driven views.
const ORDERS_BY_IDS_QUERY = `#graphql
  query GetOrdersByIds($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on Order {
        id
        name
        createdAt
        sourceName
        email
        phone
        displayFinancialStatus
        displayFulfillmentStatus
        totalPriceSet { shopMoney { amount currencyCode } }
        shippingAddress { name address1 address2 city province zip phone }
        lineItems(first: 10) { nodes { title quantity sku } }
      }
    }
  }
`;

function buildWorkerOrdersQuery(params) {
  const parts = [];

  const search = (params.get("search") || "").trim();

  if (search) {
    if (/^#?\d+$/.test(search)) {
      parts.push(`name:${search.replace(/^#/, "")}`);
    } else {
      const safeSearch = search.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
      parts.push(`"${safeSearch}"`);
    }
  }

  const payment = params.get("payment");
  const allowedPayments = [
    "paid",
    "pending",
    "authorized",
    "partially_paid",
    "partially_refunded",
    "refunded",
    "voided",
    "expired",
  ];

  if (payment && allowedPayments.includes(payment)) {
    parts.push(`financial_status:${payment}`);
  }

  const fulfillment = params.get("fulfillment");
  const allowedFulfillment = [
    "fulfilled",
    "partial",
    "unshipped",
    "on_hold",
  ];

  if (fulfillment && allowedFulfillment.includes(fulfillment)) {
    parts.push(`fulfillment_status:${fulfillment}`);
  }

  const source = params.get("source");
  const allowedSources = [
    "web",
    "pos",
    "shopify_draft_order",
  ];

  if (source && allowedSources.includes(source)) {
    parts.push(`source_name:${source}`);
  }

  return parts.length ? parts.join(" ") : null;
}

async function handleOrders(request, env, auth) {
  const url = new URL(request.url);

  const requestedFirst = Number(url.searchParams.get("first") || 25);
  const first = Number.isInteger(requestedFirst)
    ? Math.min(Math.max(requestedFirst, 1), 25)
    : 25;

  const after = url.searchParams.get("after");

  if (after && after.length > 2000) {
    return json({
      success: false,
      error: "Invalid pagination cursor",
    }, 400);
  }

  const shop = auth.employee.shop_domain;
  const mockBase = testMockBase(env);
  const accessToken = mockBase ? "local-test" : await getShopifyAccessToken(shop, env);

  // Workflow views (callbacks, pickup, VIP...) come from D1, then load those orders
  // from Shopify by ID. Without a view, the Shopify search path is unchanged.
  const view = String(url.searchParams.get("view") || "");
  let viewPage = null;
  if (view && view !== "all") {
    const page = /^\d{1,4}$/.test(after || "") ? Number(after) : 0;
    viewPage = await engine.viewOrderIds(env, auth, view, page);
    if (!viewPage) return json({ success: false, error: "Unknown view" }, 400);
    viewPage.page = page;
  }

  const response = await fetch(
    `${mockBase || `https://${shop}`}/admin/api/2026-07/graphql.json`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Access-Token": accessToken,
      },
      body: JSON.stringify(viewPage
        ? { query: ORDERS_BY_IDS_QUERY, variables: { ids: viewPage.ids } }
        : {
          query: ORDERS_QUERY,
          variables: {
            first,
            after: after || null,
            query: buildWorkerOrdersQuery(url.searchParams),
          },
        }),
    }
  );

  const payload = await response.json().catch(() => ({}));

  const okData = viewPage ? Array.isArray(payload.data?.nodes) : Boolean(payload.data?.orders);
  if (!response.ok || payload.errors?.length || !okData) {
    console.error("Shopify orders request failed", {
      shop,
      status: response.status,
      hasGraphQLErrors: Boolean(payload.errors?.length),
    });

    return json({
      success: false,
      error: "Unable to load Shopify orders",
    }, 502);
  }

  const connection = viewPage
    ? {
      nodes: payload.data.nodes.filter(Boolean),
      pageInfo: {
        hasNextPage: viewPage.hasNextPage,
        hasPreviousPage: viewPage.page > 0,
        endCursor: String(viewPage.page + 1),
      },
    }
    : payload.data.orders;
  const orders = connection.nodes || [];

  // Fetch assignment owners for the current Shopify page.
  // Assigned orders remain visible to every employee with orders.view.
  const orderIds = orders.map(order => order.id);

  let assignments = [];

  if (orderIds.length) {
    const placeholders = orderIds.map(() => "?").join(",");

    const result = await env.DB.prepare(`
      SELECT
        oa.shopify_order_id,
        oa.assigned_employee_id,
        oa.assignment_method,
        COALESCE(NULLIF(TRIM(e.display_name), ''), e.email, 'Employee #' || e.id) AS employee_name
      FROM order_assignments oa
      JOIN employees e
        ON e.id = oa.assigned_employee_id
       AND e.shop_domain = oa.shop_domain
      WHERE oa.shop_domain = ?
        AND oa.shopify_order_id IN (${placeholders})
    `).bind(shop, ...orderIds).all();

    assignments = result.results || [];
  }

  const assignmentMap = new Map(
    assignments.map(row => [
      row.shopify_order_id,
      {
        status: row.assignment_method === "claim"
          ? "claimed"
          : "assigned",
        employeeId: row.assigned_employee_id,
        employeeName: row.employee_name || null,
        isAssignedToMe:
          Number(row.assigned_employee_id) === Number(auth.employee.id),
      },
    ])
  );

  const workflowMap = await engine.workflowSummaries(env.DB, shop, orderIds);

  const enrichedOrders = orders.map(order => ({
    ...order,
    assignment: assignmentMap.get(order.id) || null,
    workflow: workflowMap.get(order.id) || null,
  }));

  return json({
    success: true,
    orders: enrichedOrders,
    pageInfo: connection.pageInfo,
  });
}


// -----------------------------------------------------------------------------
// Order assignment actions
// -----------------------------------------------------------------------------
async function handleOrderAssignment(request, env, auth, action) {
  const shop = auth.employee.shop_domain;
  const body = await request.json().catch(() => null);

  if (!body || typeof body !== "object") {
    return json({ success: false, error: "A valid JSON body is required" }, 400);
  }

  const orderId = String(body.orderId || "").trim();

  if (
    !/^gid:\/\/shopify\/Order\/\d+$/.test(orderId)
  ) {
    return json({ success: false, error: "A valid Shopify orderId is required" }, 400);
  }

  if (action === "claim") {
    const authClaim = await requirePermissionFromAuth(
      env,
      auth,
      "orders.claim"
    );
    if (authClaim) return authClaim;

    const result = await env.DB.prepare(`
      INSERT INTO order_assignments (
        shop_domain,
        shopify_order_id,
        assigned_employee_id,
        assigned_by_employee_id,
        assignment_method,
        assigned_at,
        updated_at
      )
      VALUES (?, ?, ?, ?, 'claim', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      ON CONFLICT(shop_domain, shopify_order_id) DO NOTHING
    `).bind(
      shop,
      orderId,
      auth.employee.id,
      auth.employee.id
    ).run();

    if (!Number(result.meta?.changes || 0)) {
      const current = await getOrderAssignment(env.DB, shop, orderId);
      return json({
        success: false,
        error: "This order is already reserved",
        assignment: current,
      }, 409);
    }

    await logActivity(env.DB, {
      shop,
      actorId: auth.employee.id,
      action: "order.claim",
      entityType: "shopify_order",
      entityId: orderId,
      after: {
        assigned_employee_id: auth.employee.id,
        assignment_method: "claim",
      },
    });

    return json({
      success: true,
      message: "Order reserved successfully",
      assignment: await getOrderAssignment(env.DB, shop, orderId),
    });
  }

  if (action === "assign") {
    const authAssign = await requirePermissionFromAuth(
      env,
      auth,
      "orders.reassign"
    );
    if (authAssign) return authAssign;

    const employeeId = Number(body.employeeId);
    if (!Number.isInteger(employeeId) || employeeId < 1) {
      return json({ success: false, error: "A valid employeeId is required" }, 400);
    }

    const target = await env.DB.prepare(`
      SELECT e.id, e.display_name, e.status, r.code AS role_code
      FROM employees e
      JOIN roles r ON r.id = e.role_id
      WHERE e.id = ?
        AND e.shop_domain = ?
      LIMIT 1
    `).bind(employeeId, shop).first();

    if (!target || target.status !== "active" || target.role_code !== "sales") {
      return json({
        success: false,
        error: "The selected employee must be an active Sales employee in this store",
      }, 400);
    }

    const before = await getOrderAssignment(env.DB, shop, orderId);
    const method = before ? "reassigned" : "assigned";

    await env.DB.prepare(`
      INSERT INTO order_assignments (
        shop_domain,
        shopify_order_id,
        assigned_employee_id,
        assigned_by_employee_id,
        assignment_method,
        assigned_at,
        updated_at
      )
      VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      ON CONFLICT(shop_domain, shopify_order_id) DO UPDATE SET
        assigned_employee_id = excluded.assigned_employee_id,
        assigned_by_employee_id = excluded.assigned_by_employee_id,
        assignment_method = 'reassigned',
        updated_at = CURRENT_TIMESTAMP
    `).bind(
      shop,
      orderId,
      employeeId,
      auth.employee.id,
      method
    ).run();

    const after = await getOrderAssignment(env.DB, shop, orderId);

    await logActivity(env.DB, {
      shop,
      actorId: auth.employee.id,
      action: before ? "order.reassign" : "order.assign",
      entityType: "shopify_order",
      entityId: orderId,
      before,
      after,
    });

    return json({
      success: true,
      message: before ? "Order reassigned successfully" : "Order assigned successfully",
      assignment: after,
    });
  }

  return json({ success: false, error: "Unknown assignment action" }, 400);
}

async function requirePermissionFromAuth(env, auth, permissionCode) {
  const allowed = await hasPermission(env.DB, auth.employee.id, permissionCode);
  if (allowed) return null;
  // P0 audit: refusals checked inside handlers are logged too.
  await logRefusal(env.DB, auth, {
    entityType: "permission",
    entityId: permissionCode,
    metadata: { via: "handler" },
  });

  return json({
    success: false,
    error: "Forbidden: insufficient permission",
  }, 403);
}

async function getOrderAssignment(db, shop, orderId) {
  return await db.prepare(`
    SELECT
      oa.shopify_order_id,
      oa.assigned_employee_id,
      oa.assigned_by_employee_id,
      oa.assignment_method,
      oa.assigned_at,
      oa.updated_at,
      COALESCE(NULLIF(TRIM(assigned.display_name), ''), assigned.email, 'Employee #' || assigned.id) AS employee_name
    FROM order_assignments oa
    JOIN employees assigned
      ON assigned.id = oa.assigned_employee_id
     AND assigned.shop_domain = oa.shop_domain
    WHERE oa.shop_domain = ?
      AND oa.shopify_order_id = ?
    LIMIT 1
  `).bind(shop, orderId).first();
}

async function handleOrderAssignees(env, auth) {
  const result = await env.DB.prepare(`
    SELECT e.id, COALESCE(NULLIF(TRIM(e.display_name), ''), e.email, 'Employee #' || e.id) AS display_name, e.email
    FROM employees e
    JOIN roles r ON r.id = e.role_id
    WHERE e.shop_domain = ?
      AND e.status = 'active'
      AND r.code = 'sales'
    ORDER BY e.display_name COLLATE NOCASE ASC
  `).bind(auth.employee.shop_domain).all();

  return json({
    success: true,
    employees: result.results || [],
  });
}


// -----------------------------------------------------------------------------
// Local Delivery Routes API
// New route-based delivery system. Legacy governorate schedules remain intact.
// -----------------------------------------------------------------------------

function validRouteCode(value) {
  return typeof value === "string" &&
    /^[A-Za-z0-9][A-Za-z0-9_-]{1,39}$/.test(value.trim());
}

function validCapacity(value) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= 10000;
}

// References that make a route part of delivery history.
async function routeUsage(db, routeId) {
  const row = await db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM delivery_bookings WHERE route_id = ?) AS bookings,
      (SELECT COUNT(*) FROM delivery_call_logs c
         JOIN delivery_route_slots s ON s.id = c.selected_route_slot_id
        WHERE s.route_id = ?) AS callLogs
  `).bind(routeId, routeId).first();
  return { bookings: Number(row?.bookings || 0), callLogs: Number(row?.callLogs || 0) };
}

// Areas are shared reference data (no shop column), so usage is checked
// across every route and booking, not only this shop's.
async function areaUsage(db, areaId) {
  const row = await db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM delivery_bookings WHERE area_id = ?) AS bookings,
      (SELECT COUNT(*) FROM delivery_route_areas WHERE area_id = ?) AS routes,
      (SELECT COUNT(*) FROM delivery_areas WHERE parent_area_id = ?) AS children
  `).bind(areaId, areaId, areaId).first();
  return { bookings: Number(row?.bookings || 0), routes: Number(row?.routes || 0), children: Number(row?.children || 0) };
}

async function handleRouteAdmin(request, env, auth) {
  const url = new URL(request.url);
  const path = url.pathname;
  const shop = auth.employee.shop_domain;
  const actorId = auth.employee.id;

  // GET /api/admin/routes
  if (path === "/api/admin/routes" && request.method === "GET") {
    const result = await env.DB.prepare(`
      SELECT
        r.id, r.code, r.name_ar, r.name_en, r.default_capacity,
        r.active, r.notes, r.created_at, r.updated_at,
        COUNT(DISTINCT CASE WHEN ra.active = 1 THEN ra.area_id END) AS areas_count,
        COUNT(DISTINCT CASE WHEN rd.enabled = 1 THEN rd.id END) AS enabled_days_count,
        (SELECT COUNT(*) FROM delivery_bookings b WHERE b.route_id = r.id) AS bookings_count
      FROM delivery_routes r
      LEFT JOIN delivery_route_areas ra ON ra.route_id = r.id
      LEFT JOIN delivery_route_days rd ON rd.route_id = r.id
      WHERE r.shop_domain = ?
      GROUP BY r.id
      ORDER BY r.active DESC, r.name_ar COLLATE NOCASE
    `).bind(shop).all();

    return json({ success: true, routes: result.results || [] });
  }

  // POST /api/admin/routes
  if (path === "/api/admin/routes" && request.method === "POST") {
    const body = await request.json();
    const code = String(body.code || "").trim();
    const nameAr = String(body.name_ar || "").trim();
    const nameEn = body.name_en == null ? null : String(body.name_en).trim();
    const notes = body.notes == null ? null : String(body.notes).trim();
    const capacity = body.default_capacity == null ? 30 : Number(body.default_capacity);

    if (!validRouteCode(code)) {
      return json({
        success: false,
        error: "Route code must be 2-40 characters and contain only letters, numbers, _ or -"
      }, 400);
    }
    if (!nameAr || nameAr.length > 120) {
      return json({ success: false, error: "A valid Arabic route name is required" }, 400);
    }
    if (nameEn && nameEn.length > 120) {
      return json({ success: false, error: "English route name is too long" }, 400);
    }
    if (!validCapacity(capacity)) {
      return json({ success: false, error: "default_capacity must be between 1 and 10000" }, 400);
    }

    const active = body.active === false ? 0 : 1;
    let inserted;
    try {
      inserted = await env.DB.prepare(`
        INSERT INTO delivery_routes
          (shop_domain, code, name_ar, name_en, default_capacity, active, notes, created_by_employee_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(shop, code, nameAr, nameEn || null, capacity, active, notes || null, actorId).run();
    } catch (error) {
      if (/UNIQUE constraint failed/i.test(String(error?.message || error))) {
        return json({ success: false, error: "A route with this code already exists" }, 409);
      }
      throw error;
    }

    const routeId = Number(inserted.meta?.last_row_id);
    const dayStatements = [];
    for (let weekday = 0; weekday <= 6; weekday++) {
      dayStatements.push(env.DB.prepare(`
        INSERT INTO delivery_route_days (route_id, weekday, enabled)
        VALUES (?, ?, 0)
      `).bind(routeId, weekday));
    }
    try {
      await env.DB.batch(dayStatements);
    } catch (error) {
      // The route has no dependent records yet. Remove the incomplete route so
      // a retry cannot leave a route without its seven weekday rows.
      await env.DB.prepare(`DELETE FROM delivery_routes WHERE id = ? AND shop_domain = ?`)
        .bind(routeId, shop).run();
      throw error;
    }

    const route = await env.DB.prepare(`
      SELECT id, code, name_ar, name_en, default_capacity, active, notes, created_at, updated_at
      FROM delivery_routes
      WHERE id = ? AND shop_domain = ?
    `).bind(routeId, shop).first();

    await logActivity(env.DB, {
      shop, actorId,
      action: "delivery.route.create",
      entityType: "delivery_route",
      entityId: routeId,
      after: route
    });

    return json({ success: true, route }, 201);
  }

  const routeMatch = path.match(/^\/api\/admin\/routes\/(\d+)(?:\/(areas|schedule))?$/);
  if (routeMatch) {
    const routeId = Number(routeMatch[1]);
    const subResource = routeMatch[2] || null;
    if (!Number.isSafeInteger(routeId) || routeId < 1) {
      return json({ success: false, error: "Invalid route ID" }, 400);
    }

    const route = await env.DB.prepare(`
      SELECT id, shop_domain, code, name_ar, name_en, default_capacity,
             active, notes, created_at, updated_at
      FROM delivery_routes
      WHERE id = ? AND shop_domain = ?
      LIMIT 1
    `).bind(routeId, shop).first();

    if (!route) {
      return json({ success: false, error: "Route not found" }, 404);
    }

    // GET /api/admin/routes/:id
    if (!subResource && request.method === "GET") {
      const [areas, days] = await Promise.all([
        env.DB.prepare(`
          SELECT
            ra.id AS route_area_id, ra.area_id, ra.stop_order, ra.active AS assignment_active,
            a.governorate_id, a.parent_area_id, a.name_ar, a.name_en, a.area_type,
            a.active AS area_active, g.name_ar AS governorate_name_ar,
            g.name_en AS governorate_name_en
          FROM delivery_route_areas ra
          JOIN delivery_areas a ON a.id = ra.area_id
          JOIN governorates g ON g.id = a.governorate_id
          WHERE ra.route_id = ?
          ORDER BY ra.stop_order, a.name_ar
        `).bind(routeId).all(),
        env.DB.prepare(`
          SELECT
            d.id AS route_day_id, d.weekday, d.enabled,
            s.id AS slot_id, s.start_time, s.end_time,
            s.capacity_override, s.active AS slot_active
          FROM delivery_route_days d
          LEFT JOIN delivery_route_slots s ON s.route_day_id = d.id
          WHERE d.route_id = ?
          ORDER BY d.weekday, s.start_time
        `).bind(routeId).all()
      ]);

      const dayMap = new Map();
      for (const row of (days.results || [])) {
        if (!dayMap.has(row.weekday)) {
          dayMap.set(row.weekday, {
            id: row.route_day_id,
            weekday: Number(row.weekday),
            enabled: Boolean(row.enabled),
            slots: []
          });
        }
        if (row.slot_id != null) {
          dayMap.get(row.weekday).slots.push({
            id: row.slot_id,
            start_time: row.start_time,
            end_time: row.end_time,
            capacity_override: row.capacity_override,
            active: Boolean(row.slot_active)
          });
        }
      }

      delete route.shop_domain;
      return json({
        success: true,
        route,
        areas: areas.results || [],
        days: Array.from(dayMap.values())
      });
    }

    // PUT /api/admin/routes/:id
    if (!subResource && request.method === "PUT") {
      const body = await request.json();
      const nameAr = body.name_ar === undefined ? route.name_ar : String(body.name_ar).trim();
      const nameEn = body.name_en === undefined ? route.name_en : (body.name_en == null ? null : String(body.name_en).trim());
      const notes = body.notes === undefined ? route.notes : (body.notes == null ? null : String(body.notes).trim());
      const capacity = body.default_capacity === undefined ? Number(route.default_capacity) : Number(body.default_capacity);
      const active = body.active === undefined ? Number(route.active) : (body.active === false ? 0 : 1);

      if (!nameAr || nameAr.length > 120 || (nameEn && nameEn.length > 120)) {
        return json({ success: false, error: "Invalid route name" }, 400);
      }
      if (!validCapacity(capacity)) {
        return json({ success: false, error: "default_capacity must be between 1 and 10000" }, 400);
      }
      if (![0, 1].includes(active)) {
        return json({ success: false, error: "active must be boolean" }, 400);
      }

      await env.DB.prepare(`
        UPDATE delivery_routes
        SET name_ar = ?, name_en = ?, default_capacity = ?, active = ?,
            notes = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND shop_domain = ?
      `).bind(nameAr, nameEn || null, capacity, active, notes || null, routeId, shop).run();

      const updated = await env.DB.prepare(`
        SELECT id, code, name_ar, name_en, default_capacity, active, notes, created_at, updated_at
        FROM delivery_routes WHERE id = ? AND shop_domain = ?
      `).bind(routeId, shop).first();

      await logActivity(env.DB, {
        shop, actorId,
        action: "delivery.route.update",
        entityType: "delivery_route",
        entityId: routeId,
        before: {
          name_ar: route.name_ar, name_en: route.name_en,
          default_capacity: route.default_capacity, active: route.active, notes: route.notes
        },
        after: updated
      });

      return json({ success: true, route: updated });
    }

    // DELETE /api/admin/routes/:id
    // Permanent deletion only when nothing references the route (no bookings in
    // any status, no call logs on its slots). Otherwise the route is deactivated:
    // history stays readable and the booking triggers refuse new bookings.
    if (!subResource && request.method === "DELETE") {
      const usage = await routeUsage(env.DB, routeId);
      if (usage.bookings > 0 || usage.callLogs > 0) {
        if (Number(route.active) === 1) {
          await env.DB.prepare(`
            UPDATE delivery_routes SET active = 0, updated_at = CURRENT_TIMESTAMP
            WHERE id = ? AND shop_domain = ?
          `).bind(routeId, shop).run();
        }
        await logActivity(env.DB, {
          shop, actorId,
          action: "delivery.route.deactivate",
          entityType: "delivery_route",
          entityId: routeId,
          before: { code: route.code, name_ar: route.name_ar, active: route.active },
          after: { active: 0 },
          metadata: { reason: "has_history", ...usage }
        });
        return json({
          success: true, result: "deactivated", usage,
          message: "The route has delivery history, so it was deactivated instead of deleted. Its bookings stay readable."
        });
      }
      // No history: remove the route's own configuration rows, then the route,
      // in one transaction. Foreign keys are RESTRICT, so any reference missed
      // here makes the whole batch fail instead of deleting history.
      await env.DB.batch([
        env.DB.prepare(`DELETE FROM delivery_route_areas WHERE route_id = ?`).bind(routeId),
        env.DB.prepare(`DELETE FROM delivery_route_slots WHERE route_id = ?`).bind(routeId),
        env.DB.prepare(`DELETE FROM delivery_route_days WHERE route_id = ?`).bind(routeId),
        env.DB.prepare(`DELETE FROM delivery_routes WHERE id = ? AND shop_domain = ?`).bind(routeId, shop),
      ]);
      await logActivity(env.DB, {
        shop, actorId,
        action: "delivery.route.delete",
        entityType: "delivery_route",
        entityId: routeId,
        before: { code: route.code, name_ar: route.name_ar, name_en: route.name_en, default_capacity: route.default_capacity, active: route.active },
        metadata: usage
      });
      return json({ success: true, result: "deleted", usage, message: "Route deleted permanently" });
    }

    // PUT /api/admin/routes/:id/schedule
    // Updates route weekdays and slots without deleting slot rows or booking history.
    if (subResource === "schedule" && request.method === "PUT") {
      const body = await request.json();
      if (!Array.isArray(body.days) || body.days.length !== 7) {
        return json({ success: false, error: "Exactly 7 weekdays are required" }, 400);
      }

      const dayByWeekday = new Map();
      for (const day of body.days) {
        const weekday = Number(day?.weekday);
        if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6 || dayByWeekday.has(weekday)) {
          return json({ success: false, error: "Invalid or duplicated weekday" }, 400);
        }
        if (typeof day.enabled !== "boolean" || !Array.isArray(day.slots)) {
          return json({ success: false, error: "Each weekday requires an enabled boolean and slots array" }, 400);
        }
        const seenSlotIds = new Set();
        const ranges = [];
        for (const slot of day.slots) {
          const start = String(slot?.start_time || "");
          const end = String(slot?.end_time || "");
          if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(start) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(end) || start >= end) {
            return json({ success: false, error: "Each slot must have valid start/end times and end after start" }, 400);
          }
          const capacity = slot.capacity_override == null || slot.capacity_override === ""
            ? null
            : Number(slot.capacity_override);
          if (capacity !== null && (!Number.isInteger(capacity) || capacity < 1 || capacity > 10000)) {
            return json({ success: false, error: "Slot capacity must be between 1 and 10000, or null to use route default" }, 400);
          }
          if (slot.id != null && slot.id !== "") {
            const slotId = Number(slot.id);
            if (!Number.isSafeInteger(slotId) || slotId < 1 || seenSlotIds.has(slotId)) {
              return json({ success: false, error: "Invalid or duplicated slot ID" }, 400);
            }
            seenSlotIds.add(slotId);
          }
          ranges.push({ start, end });
        }
        ranges.sort((a, b) => a.start.localeCompare(b.start));
        for (let i = 1; i < ranges.length; i++) {
          if (ranges[i].start < ranges[i - 1].end) {
            return json({ success: false, error: "Slots on the same weekday cannot overlap" }, 400);
          }
        }
        dayByWeekday.set(weekday, day);
      }
      if (dayByWeekday.size !== 7) {
        return json({ success: false, error: "All weekdays from 0 to 6 must be included" }, 400);
      }

      const existingDaysResult = await env.DB.prepare(`
        SELECT id, weekday FROM delivery_route_days WHERE route_id = ? ORDER BY weekday
      `).bind(routeId).all();
      const existingDays = new Map((existingDaysResult.results || []).map(day => [Number(day.weekday), day]));
      if (existingDays.size !== 7) {
        return json({ success: false, error: "Route weekday records are incomplete. Repair route weekdays before saving." }, 409);
      }

      const statements = [];
      for (let weekday = 0; weekday <= 6; weekday++) {
        const day = dayByWeekday.get(weekday);
        const existingDay = existingDays.get(weekday);
        statements.push(env.DB.prepare(`
          UPDATE delivery_route_days
          SET enabled = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ? AND route_id = ?
        `).bind(day.enabled ? 1 : 0, existingDay.id, routeId));

        const existingSlotsResult = await env.DB.prepare(`
          SELECT id, start_time, end_time, capacity_override, active
          FROM delivery_route_slots WHERE route_day_id = ? AND route_id = ?
        `).bind(existingDay.id, routeId).all();
        const existingSlots = existingSlotsResult.results || [];
        const byId = new Map(existingSlots.map(slot => [Number(slot.id), slot]));
        const byTime = new Map(existingSlots.map(slot => [`${slot.start_time}|${slot.end_time}`, slot]));
        // Deactivate omitted slots; never delete rows that may be referenced by bookings.
        for (const existingSlot of existingSlots) {
          statements.push(env.DB.prepare(`
            UPDATE delivery_route_slots
            SET active = 0, updated_at = CURRENT_TIMESTAMP
            WHERE id = ? AND route_id = ? AND route_day_id = ?
          `).bind(existingSlot.id, routeId, existingDay.id));
        }

        for (const slot of day.slots) {
          const submittedId = slot.id == null || slot.id === "" ? null : Number(slot.id);
          const existingBySubmittedId = submittedId == null ? null : byId.get(submittedId);
          if (submittedId != null && !existingBySubmittedId) {
            return json({ success: false, error: `Slot ${submittedId} does not belong to weekday ${weekday} of this route` }, 400);
          }
          const sameTime = byTime.get(`${slot.start_time}|${slot.end_time}`);
          const target = existingBySubmittedId || sameTime || null;
          const capacity = slot.capacity_override == null || slot.capacity_override === "" ? null : Number(slot.capacity_override);
          const active = day.enabled && slot.active !== false ? 1 : 0;

          if (target) {
            const timeChanged = target.start_time !== slot.start_time || target.end_time !== slot.end_time;
            if (timeChanged) {
              const linkedBookings = await env.DB.prepare(`
                SELECT COUNT(*) AS total FROM delivery_bookings WHERE route_slot_id = ?
              `).bind(target.id).first();
              if (Number(linkedBookings?.total || 0) > 0) {
                return json({ success: false, error: `Slot ${target.id} already has bookings. Keep its time unchanged and add a new slot instead.` }, 409);
              }
            }
            statements.push(env.DB.prepare(`
              UPDATE delivery_route_slots
              SET start_time = ?, end_time = ?, capacity_override = ?, active = ?, updated_at = CURRENT_TIMESTAMP
              WHERE id = ? AND route_id = ? AND route_day_id = ?
            `).bind(slot.start_time, slot.end_time, capacity, active, target.id, routeId, existingDay.id));
          } else {
            statements.push(env.DB.prepare(`
              INSERT INTO delivery_route_slots
                (route_id, route_day_id, start_time, end_time, capacity_override, active)
              VALUES (?, ?, ?, ?, ?, ?)
            `).bind(routeId, existingDay.id, slot.start_time, slot.end_time, capacity, active));
          }
        }
      }

      try {
        await env.DB.batch(statements);
      } catch (error) {
        if (/UNIQUE constraint failed/i.test(String(error?.message || error))) {
          return json({ success: false, error: "A slot with the same time range already exists on this weekday" }, 409);
        }
        throw error;
      }

      await logActivity(env.DB, {
        shop, actorId,
        action: "delivery.route.schedule.update",
        entityType: "delivery_route",
        entityId: routeId,
        after: { days: 7, slots: body.days.reduce((total, day) => total + day.slots.length, 0) }
      });

      return json({ success: true, message: "Route schedule saved successfully" });
    }

    // PUT /api/admin/routes/:id/areas
    // Replaces the route's area assignments while preserving area records and booking history.
    if (subResource === "areas" && request.method === "PUT") {
      const body = await request.json();
      if (!Array.isArray(body.areas)) {
        return json({ success: false, error: "areas must be an array" }, 400);
      }

      const normalized = [];
      const seen = new Set();
      for (let i = 0; i < body.areas.length; i++) {
        const item = body.areas[i];
        const areaId = Number(typeof item === "object" ? item.area_id : item);
        const stopOrder = Number(typeof item === "object" && item.stop_order != null ? item.stop_order : i + 1);
        if (!Number.isInteger(areaId) || areaId < 1 || !Number.isInteger(stopOrder) || stopOrder < 1) {
          return json({ success: false, error: "Each area requires a valid area_id and positive stop_order" }, 400);
        }
        if (seen.has(areaId)) {
          return json({ success: false, error: "Duplicate area_id in request" }, 400);
        }
        seen.add(areaId);
        normalized.push({ areaId, stopOrder });
      }
      const orders = normalized.map(x => x.stopOrder);
      if (new Set(orders).size !== orders.length) {
        return json({ success: false, error: "stop_order values must be unique" }, 400);
      }

      if (normalized.length) {
        const placeholders = normalized.map(() => "?").join(",");
        const validAreas = await env.DB.prepare(`
          SELECT id FROM delivery_areas
          WHERE active = 1 AND id IN (${placeholders})
        `).bind(...normalized.map(x => x.areaId)).all();
        if ((validAreas.results || []).length !== normalized.length) {
          return json({ success: false, error: "One or more areas do not exist or are inactive" }, 400);
        }
      }

      const beforeResult = await env.DB.prepare(`
        SELECT area_id, stop_order, active
        FROM delivery_route_areas WHERE route_id = ?
        ORDER BY stop_order
      `).bind(routeId).all();

      const statements = [
        env.DB.prepare(`DELETE FROM delivery_route_areas WHERE route_id = ?`).bind(routeId)
      ];
      for (const item of normalized) {
        statements.push(env.DB.prepare(`
          INSERT INTO delivery_route_areas (route_id, area_id, stop_order, active)
          VALUES (?, ?, ?, 1)
        `).bind(routeId, item.areaId, item.stopOrder));
      }

      try {
        await env.DB.batch(statements);
      } catch (error) {
        if (/UNIQUE constraint failed/i.test(String(error?.message || error))) {
          return json({ success: false, error: "Area assignment conflicts with an existing route order" }, 409);
        }
        throw error;
      }

      await logActivity(env.DB, {
        shop, actorId,
        action: "delivery.route.areas.update",
        entityType: "delivery_route",
        entityId: routeId,
        before: beforeResult.results || [],
        after: normalized
      });

      return json({ success: true, routeId, areas: normalized });
    }

    return json({ success: false, error: "Method not allowed for this route resource" }, 405);
  }

  // GET /api/admin/areas?governorate_id=...
  // POST /api/admin/areas
  if (path === "/api/admin/areas" && request.method === "GET") {
    const governorateId = url.searchParams.get("governorate_id");
    const search = String(url.searchParams.get("search") || "").trim();
    const type = url.searchParams.get("area_type");
    const params = [];
    // Admin listing may include deactivated areas (shown with their status).
    const includeInactive = url.searchParams.get("include_inactive") === "1";
    let where = includeInactive ? "WHERE g.active = 1" : "WHERE a.active = 1 AND g.active = 1";
    if (governorateId) {
      if (!/^\d+$/.test(governorateId)) return json({ success: false, error: "Invalid governorate_id" }, 400);
      where += " AND a.governorate_id = ?";
      params.push(Number(governorateId));
    }
    if (search) {
      where += " AND (a.name_ar LIKE ? OR a.name_en LIKE ?)";
      params.push(`%${search}%`, `%${search}%`);
    }
    if (type) {
      if (!["city", "markaz", "district", "village"].includes(type)) {
        return json({ success: false, error: "Invalid area_type" }, 400);
      }
      where += " AND a.area_type = ?";
      params.push(type);
    }
    const result = await env.DB.prepare(`
      SELECT a.id, a.governorate_id, a.parent_area_id, a.name_ar, a.name_en,
             a.area_type, a.active, g.name_ar AS governorate_name_ar,
             g.name_en AS governorate_name_en,
             (SELECT COUNT(*) FROM delivery_bookings b WHERE b.area_id = a.id) AS bookings_count,
             (SELECT COUNT(*) FROM delivery_route_areas ra WHERE ra.area_id = a.id) AS routes_count,
             (SELECT COUNT(*) FROM delivery_areas c WHERE c.parent_area_id = a.id) AS children_count
      FROM delivery_areas a
      JOIN governorates g ON g.id = a.governorate_id
      ${where}
      ORDER BY a.active DESC, g.name_ar, a.name_ar
      LIMIT 500
    `).bind(...params).all();
    return json({ success: true, areas: result.results || [] });
  }

  // DELETE /api/admin/areas/:id
  // Permanent deletion only when no booking, route assignment or child area
  // references the area. Otherwise it is deactivated: existing bookings keep
  // their area and name, and the booking triggers refuse new bookings in it.
  const areaMatch = path.match(/^\/api\/admin\/areas\/(\d+)$/);
  if (areaMatch && request.method === "DELETE") {
    const areaId = Number(areaMatch[1]);
    if (!Number.isSafeInteger(areaId) || areaId < 1) return json({ success: false, error: "Invalid area ID" }, 400);
    const area = await env.DB.prepare(`
      SELECT id, governorate_id, parent_area_id, name_ar, name_en, area_type, active
      FROM delivery_areas WHERE id = ?
    `).bind(areaId).first();
    if (!area) return json({ success: false, error: "Area not found" }, 404);
    // Areas carry no shop column. Refuse when another shop's routes or
    // bookings use it, so one shop can never change another shop's data.
    const foreign = await env.DB.prepare(`
      SELECT
        (SELECT COUNT(*) FROM delivery_route_areas ra JOIN delivery_routes r ON r.id = ra.route_id
          WHERE ra.area_id = ? AND r.shop_domain <> ?) +
        (SELECT COUNT(*) FROM delivery_bookings b WHERE b.area_id = ? AND b.shop_domain <> ?) AS total
    `).bind(areaId, shop, areaId, shop).first();
    if (Number(foreign?.total || 0) > 0) {
      return json({ success: false, error: "This area is used by another store and cannot be changed here" }, 409);
    }
    const usage = await areaUsage(env.DB, areaId);
    if (usage.bookings > 0 || usage.routes > 0 || usage.children > 0) {
      if (Number(area.active) === 1) {
        await env.DB.prepare(`UPDATE delivery_areas SET active = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).bind(areaId).run();
      }
      await logActivity(env.DB, {
        shop, actorId,
        action: "delivery.area.deactivate",
        entityType: "delivery_area",
        entityId: areaId,
        before: { name_ar: area.name_ar, name_en: area.name_en, active: area.active },
        after: { active: 0 },
        metadata: { reason: "referenced", ...usage }
      });
      return json({
        success: true, result: "deactivated", usage,
        message: "The area is used by routes or bookings, so it was deactivated instead of deleted. Existing bookings keep it."
      });
    }
    await env.DB.prepare(`DELETE FROM delivery_areas WHERE id = ?`).bind(areaId).run();
    await logActivity(env.DB, {
      shop, actorId,
      action: "delivery.area.delete",
      entityType: "delivery_area",
      entityId: areaId,
      before: area,
      metadata: usage
    });
    return json({ success: true, result: "deleted", usage, message: "Area deleted permanently" });
  }

  if (path === "/api/admin/areas" && request.method === "POST") {
    const body = await request.json();
    const governorateId = Number(body.governorate_id);
    const parentAreaId = body.parent_area_id == null || body.parent_area_id === "" ? null : Number(body.parent_area_id);
    const nameAr = String(body.name_ar || "").trim();
    const nameEn = body.name_en == null ? null : String(body.name_en).trim();
    const areaType = String(body.area_type || "");

    if (!Number.isInteger(governorateId) || governorateId < 1) {
      return json({ success: false, error: "Valid governorate_id is required" }, 400);
    }
    if (!nameAr || nameAr.length > 120 || (nameEn && nameEn.length > 120)) {
      return json({ success: false, error: "A valid area name is required" }, 400);
    }
    if (!["city", "markaz", "district", "village"].includes(areaType)) {
      return json({ success: false, error: "area_type must be city, markaz, district, or village" }, 400);
    }

    const governorate = await env.DB.prepare(`
      SELECT id FROM governorates WHERE id = ? AND active = 1
    `).bind(governorateId).first();
    if (!governorate) return json({ success: false, error: "Governorate not found or inactive" }, 404);

    if (parentAreaId !== null) {
      const parent = await env.DB.prepare(`
        SELECT id FROM delivery_areas
        WHERE id = ? AND governorate_id = ? AND active = 1
      `).bind(parentAreaId, governorateId).first();
      if (!parent) return json({ success: false, error: "Parent area must be active and in the same governorate" }, 400);
    }

    let inserted;
    try {
      inserted = await env.DB.prepare(`
        INSERT INTO delivery_areas
          (governorate_id, parent_area_id, name_ar, name_en, area_type)
        VALUES (?, ?, ?, ?, ?)
      `).bind(governorateId, parentAreaId, nameAr, nameEn || null, areaType).run();
    } catch (error) {
      if (/UNIQUE constraint failed/i.test(String(error?.message || error))) {
        return json({ success: false, error: "This area already exists under the selected parent" }, 409);
      }
      throw error;
    }

    const areaId = Number(inserted.meta?.last_row_id);
    const area = await env.DB.prepare(`
      SELECT id, governorate_id, parent_area_id, name_ar, name_en, area_type, active
      FROM delivery_areas WHERE id = ?
    `).bind(areaId).first();

    await logActivity(env.DB, {
      shop, actorId,
      action: "delivery.area.create",
      entityType: "delivery_area",
      entityId: areaId,
      after: area
    });

    return json({ success: true, area }, 201);
  }

  return json({ success: false, error: "Route admin endpoint not found" }, 404);
}


// -----------------------------------------------------------------------------
// Sales workflow
// Phase 1: manual stock check (no Shopify inventory is read or changed).
// Phase 2: customer contact outcomes + contact history.
// Ownership: orders.sales_update is required. Sales may act only on orders
// assigned to them; holders of orders.reassign (admin/supervisor) may act on any.
// -----------------------------------------------------------------------------

const ORDER_GID_PATTERN = /^gid:\/\/shopify\/Order\/\d+$/;

// outcome -> resulting stage and input rules
const CONTACT_OUTCOMES = {
  customer_confirmed: { stage: "awaiting_shipping_method", notesRequired: false, callback: "none" },
  no_answer: { stage: "awaiting_callback", notesRequired: false, callback: "optional" },
  callback: { stage: "awaiting_callback", notesRequired: false, callback: "required" },
  customer_cancelled: { stage: "cancelled", notesRequired: true, callback: "none" },
  needs_modification: { stage: "needs_modification", notesRequired: true, callback: "optional" },
};

// Stages from which a contact result may be recorded. Once a shipping method
// is chosen (standard_shipping / awaiting_customer_date / delivery_scheduled)
// contact changes must go through the shipping/booking steps instead.
const CONTACT_ALLOWED_STAGES = new Set([
  "ready_to_contact",
  "customer_contacted",
  "awaiting_callback",
  "needs_modification",
  "awaiting_shipping_method",
  "cancelled",
]);

// Stages in which the stock check may still be re-saved.
const STOCK_EDITABLE_STAGES = new Set([
  "stock_check",
  "ready_to_contact",
  "customer_contacted",
  "awaiting_callback",
  "needs_modification",
  "awaiting_shipping_method",
]);

async function authorizeOrderWork(env, auth, orderId) {
  const denied = await requirePermissionFromAuth(env, auth, "orders.sales_update");
  if (denied) return denied;

  if (await hasPermission(env.DB, auth.employee.id, "orders.reassign")) return null;

  const assignment = await getOrderAssignment(env.DB, auth.employee.shop_domain, orderId);
  if (!assignment) {
    return json({
      success: false,
      error: "Claim this order before working on it",
    }, 403);
  }
  if (Number(assignment.assigned_employee_id) !== Number(auth.employee.id)) {
    return json({
      success: false,
      error: `This order is reserved by ${assignment.employee_name || "another employee"}`,
    }, 403);
  }
  return null;
}

async function loadSalesWorkflow(db, shop, orderId) {
  return await db.prepare(`
    SELECT
      w.*,
      COALESCE(NULLIF(TRIM(sc.display_name), ''), sc.email, CASE WHEN sc.id IS NOT NULL THEN 'Employee #' || sc.id END) AS stock_checked_by_name,
      COALESCE(NULLIF(TRIM(lc.display_name), ''), lc.email, CASE WHEN lc.id IS NOT NULL THEN 'Employee #' || lc.id END) AS last_contacted_by_name
    FROM sales_order_workflows w
    LEFT JOIN employees sc ON sc.id = w.stock_checked_by_employee_id
    LEFT JOIN employees lc ON lc.id = w.last_contacted_by_employee_id
    WHERE w.shop_domain = ? AND w.shopify_order_id = ?
    LIMIT 1
  `).bind(shop, orderId).first();
}

async function loadContactLogs(db, shop, orderId) {
  const result = await db.prepare(`
    SELECT
      l.id, l.outcome, l.notes, l.callback_at, l.stage_before, l.stage_after,
      l.channel, l.purpose, l.sequence_step, l.next_contact_at,
      l.created_at, COALESCE(NULLIF(TRIM(e.display_name), ''), e.email, 'Employee #' || e.id) AS employee_name
    FROM sales_contact_logs l
    LEFT JOIN employees e ON e.id = l.employee_id
    WHERE l.shop_domain = ? AND l.shopify_order_id = ?
    ORDER BY l.created_at DESC, l.id DESC
    LIMIT 50
  `).bind(shop, orderId).all();
  return result.results || [];
}

// Accepts an ISO-8601 timestamp; returns a normalized UTC ISO string or null.
function parseCallbackAt(value) {
  if (value == null || value === "") return null;
  const text = String(value).trim();
  if (text.length > 40 || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text)) return undefined;
  const time = Date.parse(text);
  if (!Number.isFinite(time)) return undefined;
  return new Date(time).toISOString();
}

async function handleSalesWorkflow(request, env, auth, path) {
  const shop = auth.employee.shop_domain;
  const url = new URL(request.url);

  // GET /api/orders/workflow?orderId=
  if (request.method === "GET") {
    const denied = await requirePermissionFromAuth(env, auth, "orders.view");
    if (denied) return denied;

    const orderId = String(url.searchParams.get("orderId") || "").trim();
    if (!ORDER_GID_PATTERN.test(orderId)) {
      return json({ success: false, error: "A valid Shopify orderId is required" }, 400);
    }
    const [workflow, contactLogs] = await Promise.all([
      loadSalesWorkflow(env.DB, shop, orderId),
      loadContactLogs(env.DB, shop, orderId),
    ]);
    return json({ success: true, workflow: workflow || null, contactLogs });
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return json({ success: false, error: "A valid JSON body is required" }, 400);
  }
  const orderId = String(body.orderId || "").trim();
  if (!ORDER_GID_PATTERN.test(orderId)) {
    return json({ success: false, error: "A valid Shopify orderId is required" }, 400);
  }

  // POST /api/orders/workflow — manual stock check
  if (path === "/api/orders/workflow") {
    const stockStatus = String(body.stockStatus || "");
    const stockNotes = body.stockNotes == null ? null : String(body.stockNotes).trim().slice(0, 2000);
    if (!["available", "unavailable"].includes(stockStatus)) {
      return json({ success: false, error: "Choose available or unavailable after checking stock" }, 400);
    }

    // Warehouse confirms stock for any order (no claim needed); Sales keep the
    // original rule (own orders, or supervisors via orders.reassign).
    const isWarehouse = await hasPermission(env.DB, auth.employee.id, "orders.inventory_update");
    if (!isWarehouse) {
      const denied = await authorizeOrderWork(env, auth, orderId);
      if (denied) return denied;
    }

    const before = await env.DB.prepare(`
      SELECT stock_status, stock_notes, stage FROM sales_order_workflows
      WHERE shop_domain = ? AND shopify_order_id = ? LIMIT 1
    `).bind(shop, orderId).first();

    if (before && !STOCK_EDITABLE_STAGES.has(before.stage)) {
      return json({
        success: false,
        error: before.stage === "in_fulfillment"
          ? "Stock for this order is confirmed at the branch or after booking, not here"
          : "The stock check is locked because this order has already moved past customer confirmation",
      }, 409);
    }

    // Unavailable always returns the order to the stock stage. Available moves a
    // new/stock-stage order to ready_to_contact and keeps later stages unchanged.
    const nextStage = stockStatus === "unavailable"
      ? "stock_check"
      : (!before || before.stage === "stock_check" ? "ready_to_contact" : before.stage);

    await env.DB.prepare(`
      INSERT INTO sales_order_workflows
        (shop_domain, shopify_order_id, stock_status, stock_notes, stock_checked_by_employee_id, stock_checked_at, stage)
      VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP, ?)
      ON CONFLICT(shop_domain, shopify_order_id) DO UPDATE SET
        stock_status = excluded.stock_status,
        stock_notes = excluded.stock_notes,
        stock_checked_by_employee_id = excluded.stock_checked_by_employee_id,
        stock_checked_at = CURRENT_TIMESTAMP,
        stage = excluded.stage,
        updated_at = CURRENT_TIMESTAMP
    `).bind(shop, orderId, stockStatus, stockNotes, auth.employee.id, nextStage).run();

    await logActivity(env.DB, {
      shop, actorId: auth.employee.id, action: "sales.stock_check",
      entityType: "shopify_order", entityId: orderId, before,
      after: { stock_status: stockStatus, stock_notes: stockNotes, stage: nextStage },
    });

    // Confirmed stock: apply the checkout fulfillment type if none is set yet.
    let appliedType = null;
    if (stockStatus === "available") {
      try { appliedType = await engine.applyCheckoutType(env, shop, orderId, auth.employee.id); }
      catch (error) { console.error("Checkout type not applied", String(error?.message || error).slice(0, 120)); }
    }
    await engine.refreshOpsStage(env, shop, orderId, auth.employee.id, "stock_check");
    const workflow = await loadSalesWorkflow(env.DB, shop, orderId);
    return json({ success: true, message: "Stock check saved", workflow, appliedType });
  }

  // POST /api/orders/workflow/contact — record a customer contact outcome
  const outcome = String(body.outcome || "");
  const rule = CONTACT_OUTCOMES[outcome];
  if (!rule) {
    return json({
      success: false,
      error: "outcome must be customer_confirmed, no_answer, callback, customer_cancelled or needs_modification",
    }, 400);
  }
  const notes = body.notes == null ? null : (String(body.notes).trim().slice(0, 2000) || null);
  if (rule.notesRequired && !notes) {
    return json({ success: false, error: "Notes are required for this outcome" }, 400);
  }

  let callbackAt = null;
  if (rule.callback !== "none") {
    callbackAt = parseCallbackAt(body.callbackAt);
    if (callbackAt === undefined) {
      return json({ success: false, error: "callbackAt must be a valid date and time" }, 400);
    }
    if (rule.callback === "required" && !callbackAt) {
      return json({ success: false, error: "A callback date and time is required" }, 400);
    }
    if (callbackAt) {
      const t = Date.parse(callbackAt);
      if (t < Date.now() - 5 * 60 * 1000 || t > Date.now() + 60 * 24 * 3600 * 1000) {
        return json({ success: false, error: "Callback time must be in the future and within 60 days" }, 400);
      }
    }
  }

  const denied = await authorizeOrderWork(env, auth, orderId);
  if (denied) return denied;

  // SOP Part 3: a cancellation request is never applied directly. It becomes a
  // cancellation risk that a supervisor resolves with the customer (Retention).
  if (outcome === "customer_cancelled") {
    const risk = await engine.raiseCancelRiskFromContact(env, auth, orderId, notes);
    if (risk.error) return json({ success: false, error: risk.error }, 409);
    const [workflow, contactLogs] = await Promise.all([
      loadSalesWorkflow(env.DB, shop, orderId),
      loadContactLogs(env.DB, shop, orderId),
    ]);
    return json({
      success: true, cancelRisk: true, workflow, contactLogs,
      message: "Cancellation risk recorded. A supervisor decides with the customer (Retention); the order is not cancelled.",
    });
  }

  const before = await env.DB.prepare(`
    SELECT id, stock_status, stage, contact_status, contact_notes, callback_at, updated_at
    FROM sales_order_workflows
    WHERE shop_domain = ? AND shopify_order_id = ? LIMIT 1
  `).bind(shop, orderId).first();

  if (!before || before.stock_status !== "available") {
    return json({ success: false, error: "Complete the stock check (all products available) before contacting the customer" }, 409);
  }
  // After fulfillment has started, the only contact outcome accepted is a cancellation.
  const lateCancellation = before.stage === "in_fulfillment" && outcome === "customer_cancelled";
  if (!CONTACT_ALLOWED_STAGES.has(before.stage) && !lateCancellation) {
    return json({ success: false, error: `Customer contact cannot be recorded at stage ${before.stage}` }, 409);
  }

  // Optimistic concurrency: the update applies only if nobody changed the row
  // since it was read; the history row is written only when the update applied.
  const results = await env.DB.batch([
    env.DB.prepare(`
      UPDATE sales_order_workflows
      SET contact_status = ?,
          contact_notes = ?,
          callback_at = ?,
          contact_attempts = contact_attempts + 1,
          last_contacted_by_employee_id = ?,
          last_contacted_at = CURRENT_TIMESTAMP,
          stage = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND stage = ? AND updated_at = ?
    `).bind(outcome, notes, callbackAt, auth.employee.id, rule.stage, before.id, before.stage, before.updated_at),
    env.DB.prepare(`
      INSERT INTO sales_contact_logs
        (shop_domain, shopify_order_id, employee_id, outcome, notes, callback_at, stage_before, stage_after)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?
      WHERE changes() = 1
    `).bind(shop, orderId, auth.employee.id, outcome, notes, callbackAt, before.stage, rule.stage),
  ]);

  if (Number(results[0]?.meta?.changes || 0) !== 1) {
    return json({ success: false, error: "This order was updated by someone else. Reload and try again." }, 409);
  }

  await engine.refreshOpsStage(env, shop, orderId, auth.employee.id, `contact:${outcome}`);
  const [workflow, contactLogs] = await Promise.all([
    loadSalesWorkflow(env.DB, shop, orderId),
    loadContactLogs(env.DB, shop, orderId),
  ]);

  await logActivity(env.DB, {
    shop, actorId: auth.employee.id, action: "sales.contact",
    entityType: "shopify_order", entityId: orderId,
    before: {
      stage: before.stage, contact_status: before.contact_status,
      contact_notes: before.contact_notes, callback_at: before.callback_at,
    },
    after: { stage: rule.stage, contact_status: outcome, contact_notes: notes, callback_at: callbackAt },
  });

  // A cancellation releases any GDL capacity and removes the managed Shopify tags.
  let sync = null;
  if (outcome === "customer_cancelled") {
    const booking = await env.DB.prepare(`
      SELECT id, status FROM delivery_bookings WHERE shop_domain = ? AND shopify_order_id = ? AND status <> 'cancelled'
    `).bind(shop, orderId).first();
    if (booking) {
      await env.DB.prepare(`UPDATE delivery_bookings SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).bind(booking.id).run();
      await env.DB.prepare(`
        INSERT INTO delivery_booking_events (booking_id, actor_employee_id, event_type, before_json, after_json, metadata_json)
        VALUES (?, ?, 'cancelled', ?, ?, ?)
      `).bind(booking.id, auth.employee.id, JSON.stringify({ status: booking.status }), JSON.stringify({ status: "cancelled" }), JSON.stringify({ reason: "customer cancelled" })).run();
    }
    if (before.stage === "in_fulfillment") {
      try { sync = await engine.syncTags(env, shop, orderId); } catch (error) { sync = { error: String(error?.message || error) }; }
    }
  }

  return json({ success: true, message: "Customer contact saved", workflow, contactLogs, sync });
}


// Shopify order webhooks: HMAC-SHA256 of the raw body with the app secret,
// compared in constant time. Only shops with an installed token are accepted.
// The payload is never logged.
async function handleShopifyWebhook(request, env) {
  const raw = await request.text();
  const given = request.headers.get("x-shopify-hmac-sha256") || "";
  const shop = String(request.headers.get("x-shopify-shop-domain") || "").toLowerCase();
  const topic = String(request.headers.get("x-shopify-topic") || "");
  const webhookId = request.headers.get("x-shopify-webhook-id") || request.headers.get("x-shopify-event-id") || null;
  if (!env.SHOPIFY_API_SECRET || !given || !/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shop)) {
    return new Response("Unauthorized", { status: 401 });
  }
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.SHOPIFY_API_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw)));
  const expected = btoa(String.fromCharCode(...mac));
  let diff = expected.length === given.length ? 0 : 1;
  for (let i = 0; i < Math.min(expected.length, given.length); i++) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  if (diff !== 0) return new Response("Unauthorized", { status: 401 });
  const installed = await env.DB.prepare(`SELECT 1 FROM shopify_tokens WHERE shop_domain = ?`).bind(shop).first();
  if (!installed) return new Response("Unknown shop", { status: 404 });
  let payload = null;
  try { payload = JSON.parse(raw); } catch { return new Response("Bad payload", { status: 400 }); }
  try {
    return await engine.handleOrderWebhook(env, shop, topic, webhookId, payload);
  } catch (error) {
    console.error("Webhook processing failed", { topic, error: String(error?.message || error).slice(0, 160) });
    return new Response("Retry later", { status: 500 });
  }
}

// Fulfillment engine (Plan Version 3). Reuses this Worker's auth, permission,
// logging and Shopify token helpers.
const engine = createEngine({
  json,
  logActivity,
  getShopifyAccessToken,
  hasPermission,
  getOrderAssignment,
  findGovernorate,
  loadSalesWorkflow,
  loadContactLogs,
});


export default {
  // Cloudflare Cron Trigger: retries live Shopify sync jobs (notes, tags, pickup fulfillment).
  async scheduled(controller, env, ctx) {
    // Staging never runs scheduled Shopify sync or the order poll (env-guards).
    if (!scheduledAllowed(env)) return;
    ctx.waitUntil(engine.runScheduled(env).catch(error => {
      console.error("Scheduled sync failed", String(error?.message || error).slice(0, 200));
    }));
  },

  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }

    if (path === "/webhooks/shopify" && request.method === "POST") {
      return await handleShopifyWebhook(request, env);
    }

    if (ENGINE_PATHS.has(path) && ["GET", "POST"].includes(request.method)) {
      try {
        const auth = await requireActiveEmployee(request, env);
        if (auth.response) return auth.response;
        const response = await engine.handle(request, env, auth, path, url);
        // P0 audit finding 3: refusals decided inside engine.js (permission,
        // ownership and branch checks) are logged like every other refusal.
        if (response.status === 403) {
          let reason = "";
          try { reason = String((await response.clone().json())?.error || "").slice(0, 200); } catch { /* not JSON */ }
          await logRefusal(env.DB, auth, {
            entityType: "route",
            entityId: path,
            metadata: { method: request.method, path, reason },
          });
        }
        return response;
      } catch (error) {
        console.error("Engine API error:", path, String(error?.message || error).slice(0, 300));
        if (error?.code === "scope_missing") {
          return json({ success: false, error: error.message, code: "scope_missing" }, 403);
        }
        return json({ success: false, error: "Internal server error" }, 500);
      }
    }

    try {
      // Health check
      if (path === "/health" && request.method === "GET") {
        return json({
          success: true,
          service: "Alreyada Delivery API",
          database: "connected",
        });
      }


      // Exchange the current Shopify Admin ID token for an expiring offline token.
      // The ID token is validated locally before it is sent to Shopify.
      if (path === "/api/auth/token-exchange" && request.method === "POST") {
        const claims = await verifyShopifyToken(request, env);
        if (!claims) {
          return json({
            success: false,
            error: "Invalid or expired Shopify session token",
          }, 401);
        }

        if (!env.SHOPIFY_API_SECRET || !env.TOKEN_ENCRYPTION_KEY) {
          return json({
            success: false,
            error: "Worker token configuration is incomplete",
          }, 500);
        }

        const shop = new URL(claims.dest).hostname.toLowerCase();
        const tokenResponse = await exchangeShopifyIdToken(
          request.headers.get("Authorization").replace(/^Bearer\s+/i, "").trim(),
          shop,
          env
        );

        await persistShopifyTokenPair(env.DB, shop, tokenResponse, env);

        // Fill in the staff member's name/email when the employee record lacks them.
        // Never blocks sign-in; the online token itself is discarded.
        try {
          await captureEmployeeIdentity(request, env, claims, shop);
        } catch (identityError) {
          console.error("Employee identity capture skipped", { shop, reason: String(identityError?.message || identityError).slice(0, 120) });
        }

        return json({
          success: true,
          shop,
          tokenStored: true,
          accessTokenExpiresAt: shopifyTokenExpiry(tokenResponse.expires_in, "expires_in"),
          refreshTokenExpiresAt: shopifyTokenExpiry(
            tokenResponse.refresh_token_expires_in,
            "refresh_token_expires_in"
          ),
          scope: tokenResponse.scope || null,
        });
      }

      // Current employee profile and permissions
      if (path === "/api/me" && request.method === "GET") {
        const auth = await getEmployee(request, env);

        if (auth.error) {
          return json({
            success: false,
            error: "Unauthorized Shopify request",
          }, 401);
        }

        const permissions = auth.employee.status === "active"
          ? (await env.DB.prepare(`
              SELECT p.code
              FROM employees e
              JOIN role_permissions rp ON rp.role_id = e.role_id
              JOIN permissions p ON p.id = rp.permission_id
              WHERE e.id = ?
              ORDER BY p.code
            `).bind(auth.employee.id).all()).results.map(row => row.code)
          : [];

        return json({
          success: true,
          employee: auth.employee,
          permissions,
        });
      }


      // Read Shopify orders with D1 assignment information.
      // All employees with orders.view can see assigned and unassigned orders.
      if (path === "/api/orders" && request.method === "GET") {
        const auth = await requirePermission(
          request,
          env,
          "orders.view"
        );

        if (auth.response) return auth.response;

        return await handleOrders(request, env, auth);
      }


      // Sales workflow: read status, save manual stock check, record customer contact.
      if (
        (path === "/api/orders/workflow" && ["GET", "POST"].includes(request.method)) ||
        (path === "/api/orders/workflow/contact" && request.method === "POST")
      ) {
        const auth = await requireActiveEmployee(request, env);
        if (auth.response) return auth.response;
        return await handleSalesWorkflow(request, env, auth, path);
      }

      // Claim an unassigned order for the current Sales employee.
      if (path === "/api/orders/claim" && request.method === "POST") {
        const auth = await requireActiveEmployee(request, env);
        if (auth.response) return auth.response;
        return await handleOrderAssignment(request, env, auth, "claim");
      }

      // Assign or reassign an order to an active Sales employee.
      if (path === "/api/orders/assign" && request.method === "POST") {
        const auth = await requireActiveEmployee(request, env);
        if (auth.response) return auth.response;
        return await handleOrderAssignment(request, env, auth, "assign");
      }

      // Active Sales employees available for assignment.
      if (path === "/api/orders/assignees" && request.method === "GET") {
        const auth = await requirePermission(request, env, "orders.reassign");
        if (auth.response) return auth.response;
        return await handleOrderAssignees(env, auth);
      }

      // Employee management: Admin permission required
      if (
        path === "/api/admin/employees" &&
        (request.method === "GET" || request.method === "POST")
      ) {
        const auth = await requirePermission(
          request,
          env,
          "employees.manage"
        );

        if (auth.response) return auth.response;

        return await handleEmployeeAdmin(request, env, auth);
      }


      // Local delivery route and area administration.
      if (
        (path === "/api/admin/routes" ||
         path === "/api/admin/areas" ||
         /^\/api\/admin\/areas\/\d+$/.test(path) ||
         /^\/api\/admin\/routes\/\d+(?:\/(?:areas|schedule))?$/.test(path)) &&
        ["GET", "POST", "PUT", "DELETE"].includes(request.method)
      ) {
        // Deleting or deactivating routes and areas is delivery setup, like the
        // weekly schedule: delivery.schedule.manage (Admin, Shipping Team).
        const requiredPermission = path.endsWith("/schedule") || request.method === "DELETE"
          ? "delivery.schedule.manage"
          : "delivery.booking.manage";
        const auth = await requirePermission(
          request,
          env,
          requiredPermission
        );
        if (auth.response) return auth.response;
        return await handleRouteAdmin(request, env, auth);
      }

      // Get governorates: active employees only.
      if (path === "/api/governorates" && request.method === "GET") {
        const auth = await requireActiveEmployee(request, env);
        if (auth.response) return auth.response;

        const result = await env.DB.prepare(`
          SELECT id, code, name_ar, name_en, active
          FROM governorates
          WHERE active = 1
          ORDER BY name_ar ASC
        `).all();

        return json({
          success: true,
          total: result.results.length,
          governorates: result.results,
        });
      }

      // Get delivery schedule: active employees only.
      if (path === "/api/schedule" && request.method === "GET") {
        const auth = await requireActiveEmployee(request, env);
        if (auth.response) return auth.response;

        const province = url.searchParams.get("province");

        if (!province) {
          return json({
            success: false,
            error: "Province is required",
          }, 400);
        }

        const governorate = await findGovernorate(
          env.DB,
          province
        );

        if (!governorate) {
          return json({
            success: false,
            error: "Governorate not found",
          }, 404);
        }

        const result = await env.DB.prepare(`
          SELECT
            d.id AS day_id,
            d.weekday,
            d.enabled,
            s.id AS slot_id,
            s.start_time,
            s.end_time,
            s.active AS slot_active,
            s.capacity
          FROM delivery_days d
          LEFT JOIN delivery_slots s
            ON s.delivery_day_id = d.id
          WHERE d.governorate_id = ?
          ORDER BY d.weekday, s.start_time
        `).bind(governorate.id).all();

        const daysMap = new Map();

        for (const row of result.results) {
          if (!daysMap.has(row.weekday)) {
            daysMap.set(row.weekday, {
              weekday: row.weekday,
              enabled: Boolean(row.enabled),
              slots: [],
            });
          }

          if (row.slot_id) {
            daysMap.get(row.weekday).slots.push({
              id: row.slot_id,
              start_time: row.start_time,
              end_time: row.end_time,
              active: Boolean(row.slot_active),
              capacity: row.capacity,
            });
          }
        }

        return json({
          success: true,
          governorate,
          days: Array.from(daysMap.values()),
        });
      }

      // Save delivery schedule: requires delivery.schedule.manage
      if (
        path === "/api/admin/schedule" &&
        request.method === "POST"
      ) {
        const auth = await requirePermission(
          request,
          env,
          "delivery.schedule.manage"
        );

        if (auth.response) return auth.response;

        const body = await request.json();

        if (!body.province) {
          return json({
            success: false,
            error: "Province code is required",
          }, 400);
        }

        const validationError = validateSchedule(body.days);

        if (validationError) {
          return json({
            success: false,
            error: validationError,
          }, 400);
        }

        const governorate = await findGovernorate(
          env.DB,
          body.province
        );

        if (!governorate) {
          return json({
            success: false,
            error: "Governorate not found",
          }, 404);
        }

        let existingDays = await env.DB.prepare(`
          SELECT id, weekday
          FROM delivery_days
          WHERE governorate_id = ?
        `).bind(governorate.id).all();

        const existingWeekdays = new Set(
          existingDays.results.map(row => Number(row.weekday))
        );

        const missingDays = [];

        for (let weekday = 0; weekday <= 6; weekday++) {
          if (!existingWeekdays.has(weekday)) {
            missingDays.push(
              env.DB.prepare(`
                INSERT INTO delivery_days
                  (governorate_id, weekday, enabled)
                VALUES (?, ?, 0)
              `).bind(governorate.id, weekday)
            );
          }
        }

        if (missingDays.length) {
          await env.DB.batch(missingDays);
        }

        existingDays = await env.DB.prepare(`
          SELECT id, weekday
          FROM delivery_days
          WHERE governorate_id = ?
        `).bind(governorate.id).all();

        const dayIds = new Map(
          existingDays.results.map(row => [
            Number(row.weekday),
            row.id
          ])
        );

        if (dayIds.size !== 7) {
          return json({
            success: false,
            error: "Unable to initialize all 7 weekdays",
          }, 500);
        }

        const statements = [];

        for (const day of body.days) {
          const dayId = dayIds.get(day.weekday);

          statements.push(
            env.DB.prepare(`
              UPDATE delivery_days
              SET enabled = ?
              WHERE id = ? AND governorate_id = ?
            `).bind(
              day.enabled ? 1 : 0,
              dayId,
              governorate.id
            )
          );

          // Preserve existing slot IDs.
          statements.push(
            env.DB.prepare(`
              UPDATE delivery_slots
              SET active = 0
              WHERE delivery_day_id = ?
            `).bind(dayId)
          );

          const existingSlots = await env.DB.prepare(`
            SELECT id, start_time, end_time
            FROM delivery_slots
            WHERE delivery_day_id = ?
          `).bind(dayId).all();

          const existingById = new Map(
            existingSlots.results.map(slot => [
              Number(slot.id),
              slot
            ])
          );

          const existingByTime = new Map(
            existingSlots.results.map(slot => [
              `${slot.start_time}|${slot.end_time}`,
              slot
            ])
          );

          for (const slot of day.slots) {
            const submittedId = Number(slot.id);

            const existing = Number.isInteger(submittedId)
              ? existingById.get(submittedId)
              : null;

            const sameTime = existingByTime.get(
              `${slot.start_time}|${slot.end_time}`
            );

            if (existing) {
              statements.push(
                env.DB.prepare(`
                  UPDATE delivery_slots
                  SET
                    start_time = ?,
                    end_time = ?,
                    active = ?,
                    capacity = ?
                  WHERE id = ? AND delivery_day_id = ?
                `).bind(
                  slot.start_time,
                  slot.end_time,
                  slot.active === false ? 0 : 1,
                  Number(slot.capacity),
                  existing.id,
                  dayId
                )
              );

            } else if (sameTime) {
              statements.push(
                env.DB.prepare(`
                  UPDATE delivery_slots
                  SET active = ?, capacity = ?
                  WHERE id = ? AND delivery_day_id = ?
                `).bind(
                  slot.active === false ? 0 : 1,
                  Number(slot.capacity),
                  sameTime.id,
                  dayId
                )
              );

            } else {
              statements.push(
                env.DB.prepare(`
                  INSERT INTO delivery_slots
                    (delivery_day_id, start_time, end_time, active, capacity)
                  VALUES (?, ?, ?, ?, ?)
                `).bind(
                  dayId,
                  slot.start_time,
                  slot.end_time,
                  slot.active === false ? 0 : 1,
                  Number(slot.capacity)
                )
              );
            }
          }
        }

        await env.DB.batch(statements);

        await logActivity(env.DB, {
          shop: auth.employee.shop_domain,
          actorId: auth.employee.id,
          action: "delivery.schedule.update",
          entityType: "governorate",
          entityId: governorate.id,
          after: {
            province: governorate.code,
            days: body.days.length,
          },
        });

        return json({
          success: true,
          message: `${governorate.name_ar} schedule saved successfully`,
          governorate,
        });
      }

      if (
        !["GET", "POST", "PUT", "PATCH"].includes(request.method)
      ) {
        return json({
          success: false,
          error: "Method not allowed",
        }, 405);
      }

      return json({
        success: false,
        error: "Route not found",
      }, 404);

    } catch (error) {
      console.error("Delivery API error:", error);

      return json({
        success: false,
        error: "Internal server error",
      }, 500);
    }
  },
};
