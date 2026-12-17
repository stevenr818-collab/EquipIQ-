import OpenAI from "openai";
import formidable from "formidable";
import fs from "fs";

export const config = {
  api: {
    bodyParser: false,
  },
};

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

export default async function handler(req, res) {
  // Allow Android app to communicate with Vercel
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  // 1. Health check
  if (req.method === "GET" && (req.url === "/" || req.url === "/api")) {
    return res.status(200).json({ status: "online", sold_prices_configured: true });
  }

  // 2. Google Lens-style Photo Appraisal
  if (req.method === "POST") {
    const form = formidable({ multiples: false });

    form.parse(req, async (err, fields, files) => {
      if (err) {
        return res.status(500).json({ error: "Failed to parse photo" });
      }

      try {
        const photoFile = files.photo?.[0] || files.photo;
        if (!photoFile) {
          return res.status(400).json({ error: "No photo attached" });
        }

        const imageBuffer = fs.readFileSync(photoFile.filepath);
        const base64Image = imageBuffer.toString("base64");

        const response = await openai.chat.completions.create({
          model: "gpt-4o",
          messages: [
            {
              role: "system",
              content: `You are EquipIQ, an elite industrial equipment and tool appraiser.
Inspect the uploaded image (equipment body, data plate, or tool).
Identify the make and model even if the photo is blurry, oily, or taken at an angle.
Estimate fair market resale comps across Facebook Marketplace, OfferUp, and eBay, and estimate scrap floor value based on equipment weight.

Return ONLY a raw JSON object with this exact structure:
{
  "manufacturer": "Brand (e.g. Caterpillar, DeWalt, Bobcat, Miller, Kubota)",
  "model": "Model (e.g. 259D, DCD996, S185, Millermatic 211)",
  "category": "Category (e.g. Compact Track Loader, Hammer Drill, MIG Welder)",
  "estimated_resale": 1200.00,
  "estimated_weight_lb": 500,
  "estimated_scrap_value": 40.00
}`,
            },
            {
              role: "user",
              content: [
                { type: "text", text: "Identify this equipment and estimate resale comps and scrap floor." },
                {
                  type: "image_url",
                  image_url: { url: `data:image/jpeg;base64,${base64Image}` },
                },
              ],
            },
          ],
          response_format: { type: "json_object" },
          max_tokens: 400,
        });

        const result = JSON.parse(response.choices[0].message.content);
        return res.status(200).json(result);
      } catch (error) {
        console.error("OpenAI appraisal error:", error);
        return res.status(500).json({ error: error.message });
      }
    });
    return;
  }

  // 3. Resale Comps Search
  if (req.method === "GET" && req.url.includes("resale")) {
    const url = new URL(req.url, `https://${req.headers.host}`);
    const model = url.searchParams.get("model") || "";

    try {
      const response = await openai.chat.completions.create({
        model: "gpt-4o-mini",
        messages: [
          {
            role: "system",
            content: "Estimate average resale value for this equipment on Craigslist/FB Marketplace/eBay. Return ONLY JSON: { \"resale\": 500.0, \"sales_count\": 5, \"days\": 60 }",
          },
          { role: "user", content: `Model: ${model}` },
        ],
        response_format: { type: "json_object" },
      });
      return res.status(200).json(JSON.parse(response.choices[0].message.content));
    } catch (e) {
      return res.status(500).json({ error: e.message });
    }
  }

  // 4. Scrap Benchmark Search
  if (req.method === "GET" && req.url.includes("scrap")) {
    const url = new URL(req.url, `https://${req.headers.host}`);
    const model = url.searchParams.get("model") || "";

    try {
      const response = await openai.chat.completions.create({
        model: "gpt-4o-mini",
        messages: [
          {
            role: "system",
            content: "Estimate machine dry weight in pounds and scrap value at $0.08/lb. Return ONLY JSON: { \"benchmark\": 160.0, \"weight_lb\": 2000, \"rate_per_lb\": 0.08, \"yard\": \"Local Yard\", \"price_date\": \"Today\" }",
          },
          { role: "user", content: `Model: ${model}` },
        ],
        response_format: { type: "json_object" },
      });
      return res.status(200).json(JSON.parse(response.choices[0].message.content));
    } catch (e) {
      return res.status(500).json({ error: e.message });
    }
  }

  return res.status(404).json({ error: "Route not found" });
}
