import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3001;

/**
 * ✅ Allowed origins (frontend domains)
 * NOTE: Bolt url exact match hona chahiye
 */
const allowedOrigins = [
  "https://full-stack-weather-f-qjkp.bolt.host",
  "http://localhost:5174",
  "http://localhost:3000",
];

const corsOptions = {
  origin: (origin, cb) => {
    if (!origin) return cb(null, true); // allow curl/postman
    if (allowedOrigins.includes(origin)) return cb(null, true);
    return cb(new Error("Not allowed by CORS: " + origin));
  },
  methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
};

app.use(cors(corsOptions));

// ✅ Express v5 fix
app.options(/.*/, cors(corsOptions));  // <-- ONLY this if you want


/**
 * ✅ Parse JSON
 */
app.use(express.json());

/**
 * ✅ Debug ENV (safe)
 */
if (!process.env.OPENWEATHER_API_KEY) console.warn("⚠️ OPENWEATHER_API_KEY missing");
if (!process.env.SUPABASE_URL) console.warn("⚠️ SUPABASE_URL missing");
if (!process.env.SUPABASE_SERVICE_ROLE_KEY) console.warn("⚠️ SUPABASE_SERVICE_ROLE_KEY missing");

console.log("✅ SUPABASE_URL:", process.env.SUPABASE_URL);
console.log("✅ SERVICE KEY starts:", process.env.SUPABASE_SERVICE_ROLE_KEY?.slice(0, 15), "...");

/**
 * ✅ Supabase Admin Client
 */
const supabaseAdmin = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  {
    auth: { persistSession: false },
  }
);

/**
 * ✅ Root route (Railway quick test)
 */
app.get("/", (req, res) => {
  res.send("Weather backend running ✅");
});

/**
 * ✅ Health check (important for UptimeRobot / keep alive)
 * Railway sleep avoid karne ke liye
 */
app.get("/api/health", (req, res) => {
  res.status(200).json({ ok: true, message: "Backend is running ✅" });
});

/**
 * ✅ Fetch weather + save into DB
 */
app.get("/api/weather", async (req, res) => {
  try {
    const city = (req.query.city || "").toString().trim();

    if (!city) return res.status(400).json({ error: "city query parameter is required" });

    if (!process.env.OPENWEATHER_API_KEY) {
      return res.status(500).json({ error: "OPENWEATHER_API_KEY not configured" });
    }

    const weatherUrl = `https://api.openweathermap.org/data/2.5/weather?q=${encodeURIComponent(
      city
    )},IN&units=metric&appid=${process.env.OPENWEATHER_API_KEY}`;

    /**
     * ✅ Timeout added (important)
     * Many times OpenWeather slow => fetch hangs => browser shows failed to fetch
     */
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 12000); // 12 sec

    let apiRes;
    try {
      apiRes = await fetch(weatherUrl, { signal: controller.signal });
    } finally {
      clearTimeout(timeoutId);
    }

    const apiData = await apiRes.json();

    if (!apiRes.ok) {
      return res.status(apiRes.status).json({
        error: apiData?.message || "Failed to fetch weather",
      });
    }

    const payload = {
      city_name: apiData?.name || city,
      country: apiData?.sys?.country || "IN",
      description: apiData?.weather?.[0]?.description || "",
      temperature: apiData?.main?.temp ?? null,
      humidity: apiData?.main?.humidity ?? null,
      timezone: apiData?.timezone ?? null,
    };

    const { data: inserted, error: insertError } = await supabaseAdmin
      .from("weather_logs")
      .insert(payload)
      .select()
      .single();

    if (insertError) {
      return res.status(500).json({
        error: "DB insert failed",
        details: insertError.message,
      });
    }

    return res.json({
      success: true,
      weather: inserted,
    });
  } catch (err) {
    console.error("❌ /api/weather error:", err);

    if (err.name === "AbortError") {
      return res.status(504).json({ error: "Weather API timeout, try again" });
    }

    return res.status(500).json({ error: err.message || "Server error" });
  }
});

/**
 * ✅ History endpoint
 */
app.get("/api/history", async (req, res) => {
  try {
    const city = (req.query.city || "").toString().trim();

    if (!city) return res.status(400).json({ error: "city query parameter is required" });

    const { data, error } = await supabaseAdmin
      .from("weather_logs")
      .select("*")
      .ilike("city_name", city) // you can change to `%${city}%` if needed
      .order("created_at", { ascending: false })
      .limit(10);

    if (error) return res.status(500).json({ error: error.message });

    return res.json({ success: true, history: data || [] });
  } catch (err) {
    console.error("❌ /api/history error:", err);
    return res.status(500).json({ error: err.message || "Server error" });
  }
});

/**
 * ✅ Start server
 */
app.listen(PORT, () => {
  console.log(`✅ Backend running on port ${PORT}`);
});
