// // ==================================================================
// import express from "express";
// import cors from "cors";
// import "dotenv/config";
// import { VNPay } from "vnpay";
// import mysql from "mysql2/promise";
// import crypto from "crypto";
// import qs from "qs";

// // ✅ Hàm xác minh checksum (chuẩn VNPay)
// function verifyReturnUrlDebug(vnpParams, secretKey) {
//   // 👉 Lấy ra tất cả tham số bắt đầu bằng vnp_
//   const input = {};
//   Object.keys(vnpParams).forEach((key) => {
//     if (key.startsWith("vnp_")) input[key] = vnpParams[key];
//   });

//   const secureHash = (input["vnp_SecureHash"] || "").trim();
//   delete input["vnp_SecureHash"];
//   delete input["vnp_SecureHashType"];

//   // ✅ Sắp xếp theo thứ tự alphabet
//   const sorted = Object.keys(input)
//     .sort()
//     .reduce((acc, k) => {
//       acc[k] = input[k];
//       return acc;
//     }, {});

//   // ✅ Dùng encodeURIComponent & thay %20 bằng '+'
//   const signData = Object.keys(sorted)
//     .map((k) => `${k}=${encodeURIComponent(sorted[k])}`)
//     .join("&")
//     .replace(/%20/g, "+");

//   // ✅ Tạo HMAC SHA512
//   const hmac = crypto
//     .createHmac("sha512", secretKey)
//     .update(Buffer.from(signData, "utf-8"))
//     .digest("hex");

//   // ✅ Kiểm tra khớp chữ ký
//   const isVerified = secureHash.toLowerCase() === hmac.toLowerCase();

//   return {
//     ...vnpParams,
//     secureHash,
//     debug: { signData, hmac, secretKeyShort: secretKey.slice(0, 6) + "..." },
//     isVerified,
//     isSuccess: vnpParams["vnp_ResponseCode"] === "00",
//     message: isVerified
//       ? "✅ Verified OK"
//       : "❌ Wrong checksum (expected signature mismatch)",
//   };
// }
// const app = express();
// app.use(cors());
// app.use(express.json());

// const PORT = process.env.PORT || 3000;

// // ✅ Khởi tạo VNPay
// const vnpay = new VNPay({
//   tmnCode: process.env.VNP_TMN_CODE,
//   secureSecret: process.env.VNP_HASH_SECRET,
//   testMode: true,
// });

// // ✅ Kết nối MySQL
// let db;
// try {
//   db = await mysql.createPool({
//     host: process.env.DB_HOST,
//     user: process.env.DB_USER,
//     password: process.env.DB_PASS || "",
//     database: process.env.DB_NAME,
//   });
//   console.log("DB pool created");
// } catch (e) {
//   console.log("DB not available:", e.message);
//   db = null;
// }

// // ✅ Chuẩn hóa số tiền
// function normalizeAmount(raw) {
//   if (!raw) return { ok: false, reason: "missing" };

//   // Xóa ký tự không cần thiết (, . khoảng trắng)
//   const cleaned = String(raw).replace(/[,.\s]/g, "");
//   if (!/^\d+$/.test(cleaned))
//     return { ok: false, reason: "not_numeric", raw: cleaned };
//   const value = Number(cleaned);

//   return { ok: true, amountVND: value, vnpAmount: value };
// }

// // ✅ API tạo link thanh toán
// app.get("/create_payment", (req, res) => {
//   try {
//     const rawAmount = req.query.amount ?? req.query.vnp_Amount;
//     const email = req.query.email ?? "guest";
//     const cartId = req.query.cartId ?? null;
//     const clientIp =
//       req.headers["x-forwarded-for"] ||
//       req.socket.remoteAddress ||
//       "127.0.0.1";

//     const normalized = normalizeAmount(rawAmount);
//     if (!normalized.ok) {
//       return res
//         .status(400)
//         .json({ error: "Số tiền không hợp lệ", reason: normalized.reason });
//     }

//     const vnpUrl = vnpay.buildPaymentUrl({
//       vnp_Amount: normalized.vnpAmount * 1,
//       vnp_IpAddr: clientIp,
//       vnp_TxnRef: Date.now().toString(),
//       vnp_OrderInfo: `Thanh toán giỏ hàng ${cartId ?? "guest"} - ${email}`,
//       vnp_ReturnUrl: `http://localhost:${PORT}/payment?email=${encodeURIComponent(email )}&cartId=${encodeURIComponent(cartId ?? "")}`,
//     });

//     return res.json({ url: vnpUrl });
//   } catch (err) {
//     console.error("❌ create_payment error:", err);
//     return res.status(500).json({ error: "Không thể tạo link VNPay" });
//   }
// });

// // ✅ API xử lý callback VNPay
// app.get("/payment", async (req, res) => {
//   try {
//     const vnp_Params = req.query;
//     console.log("📦 vnpay_return raw:", vnp_Params);

//     const verified = verifyReturnUrlDebug(vnp_Params, process.env.VNP_HASH_SECRET);
//     console.log("🔐 verifyReturnUrl =>", verified);

//     if (!verified.isVerified || !verified.isSuccess) {
//       return res.redirect(
//         process.env.VNP_RETURN_URL + `?status=failure&message=${encodeURIComponent("Thanh toán thất bại hoặc sai checksum!")}`
//       );
//     }

//     const paidVND = Number(verified.vnp_Amount) / 100;
//     const email = req.query.email || "guest";
//     const cartId = req.query.cartId || null;
//     const paymentId = verified.vnp_TransactionNo;
//     const bankCode = verified.vnp_BankCode || "vnpay";

//     console.log(`✅ Payment success: ${paidVND} VND, Email: ${email}, Cart: ${cartId}`);

//     // ============================
//     // 1️⃣ Lưu vào bảng payments
//     // ============================
//     await db.execute(
//       `INSERT INTO payments (payment_id, payment_method)
//        VALUES (?, ?)
//        ON DUPLICATE KEY UPDATE payment_method = VALUES(payment_method)`,
//       [paymentId, bankCode]
//     );
//     console.log("💾 Payment saved:", paymentId);

//     // ============================
//     // 2️⃣ Lưu vào bảng orders
//     // ============================
//     const [orderResult] = await db.execute(
//       `INSERT INTO orders (email, order_date, order_status, total_amount, payment_id)
//        VALUES (?, NOW(), ?, ?, ?)`,
//       [email, "Order Accepted !", paidVND, paymentId]
//     );
//     const orderId = orderResult.insertId;
//     console.log("🧾 Order created:", orderId);

//     // ============================
//     // 3️⃣ Thêm sản phẩm từ giỏ hàng
//     // ============================
//     const [cartItems] = await db.execute(
//       `SELECT product_id, quantity, product_price, discount FROM cart_items WHERE cart_id = ?`,
//       [cartId]
//     );

//     for (const item of cartItems) {
//       await db.execute(
//         `INSERT INTO order_items (discount, ordered_product_price, quantity, order_id, product_id)
//          VALUES (?, ?, ?, ?, ?)`,
//         [
//           item.discount || 0,
//           item.product_price ,
//           item.quantity,
//           orderId,
//           item.product_id,
//         ]
//       );
//     }
//     console.log("✅ Added all order_items");

//     // ============================
//     // 4️⃣ Xóa giỏ hàng
//     // ============================
//     await db.execute(`DELETE FROM cart_items WHERE cart_id = ?`, [cartId]);
//     console.log("🗑️ Cart cleared.");

//     // ============================
//     // 5️⃣ Trả kết quả
//     // ============================
// res.redirect(
//   process.env.VNP_RETURN_URL + `?status=success&orderId=${orderId}&amount=${paidVND}&email=${encodeURIComponent(email)}`
// );  } catch (err) {
//     console.error("❌ /payment error:", err);
//     res.status(500).send("Đã xảy ra lỗi khi xử lý thanh toán.");

//   }
// });

// // =============================================
// // API MỚI CHO GEMINI
// // =============================================

// // Middleware (giả lập) để lấy email từ token
// // Trong thực tế, bạn nên dùng một middleware JWT chuẩn
// const authenticate = (req, res, next) => {
//   // TODO: Giải mã token từ req.headers.authorization
//   // Tạm thời chúng ta sẽ giả lập email (hoặc bạn có thể lấy từ body)
//   req.userEmail = "anh0@gmail.com"; // Giả lập, bạn nên lấy từ token
//   next();
// };


// // API endpoint mới mà app Expo sẽ gọi
// app.post("/ask-gemini", authenticate, async (req, res) => {
//   const { prompt } = req.body;
//   const userEmail = req.userEmail; // Lấy từ middleware

//   if (!prompt) {
//     return res.status(400).json({ error: "Missing prompt" });
//   }

//   const geminiApiKey = process.env.GEMINI_API_KEY;
//   const geminiApiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-09-2025:generateContent?key=${geminiApiKey}`;

//   try {
//     // 1. (TÙY CHỌN) Lấy dữ liệu từ database
//     // Ví dụ: Nếu người dùng hỏi về đơn hàng
//     let contextData = "";
//     if (prompt.includes("đơn hàng") && db) {
//       const [orders] = await db.execute(
//         `SELECT order_id, total_amount, order_status 
//          FROM orders 
//          WHERE email = ? 
//          ORDER BY order_date DESC 
//          LIMIT 3`,
//         [userEmail]
//       );
      
//       if (orders.length > 0) {
//         contextData = "Dưới đây là lịch sử đơn hàng của người dùng:\n" + 
//                       JSON.stringify(orders) + 
//                       "\n\n";
//       } else {
//         contextData = "Người dùng này chưa có đơn hàng nào.\n\n";
//       }
//     }

//     // 2. Tạo prompt cuối cùng (ghép context và câu hỏi)
//     const finalPrompt = contextData + "Câu hỏi của người dùng: " + prompt;
//     console.log("Final Prompt:", finalPrompt);

//     // 3. Xây dựng payload cho Gemini
//     const payload = {
//       contents: [{ parts: [{ text: finalPrompt }] }],
//       // (Tùy chọn) Thêm system instruction
//       systemInstruction: {
//         parts: [{ text: "Bạn là một trợ lý ảo hữu ích cho một cửa hàng thương mại điện tử." }]
//       }
//     };

//     // 4. Gọi API của Gemini
//     const apiResponse = await fetch(geminiApiUrl, {
//       method: 'POST',
//       headers: { 'Content-Type': 'application/json' },
//       body: JSON.stringify(payload)
//     });

//     if (!apiResponse.ok) {
//       const errorData = await apiResponse.json();
//       console.error("Gemini API Error:", errorData);
//       return res.status(apiResponse.status).json({ error: "Gemini API error", details: errorData });
//     }

//     const result = await apiResponse.json();
    
//     // 5. Trích xuất và gửi câu trả lời về cho app
//     const textResponse = result.candidates?.[0]?.content?.parts?.[0]?.text;
//     if (textResponse) {
//       res.json({ response: textResponse });
//     } else {
//       res.status(500).json({ error: "Không nhận được phản hồi từ Gemini." });
//     }

//   } catch (err) {
//     console.error("❌ /ask-gemini error:", err);
//     res.status(500).json({ error: "Lỗi server nội bộ." });
//   }
// });


// app.listen(PORT, () =>
//   console.log(`VNPay server running on http://localhost:${PORT}`)
// );

// //==================================================================
import express from "express";
import cors from "cors";
import "dotenv/config";
import { VNPay } from "vnpay";
import mysql from "mysql2/promise";
import crypto from "crypto";
import qs from "qs";
// 1. IMPORT GEMINI (Bạn đã có)
import { GoogleGenerativeAI } from "@google/generative-ai";

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3000;

// ======================================================
// CẤU HÌNH CŨ (GIỮ NGUYÊN)
// ======================================================

// ✅ Khởi tạo VNPay (Giữ nguyên)
const vnpay = new VNPay({
 tmnCode: process.env.VNP_TMN_CODE,
 secureSecret: process.env.VNP_HASH_SECRET,
 testMode: true,
});

// ✅ Khởi tạo Gemini (Bạn đã có)
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
const geminiModel = genAI.getGenerativeModel({ model: "gemini-pro" }); // Giữ nguyên gemini-pro

// ✅ Kết nối MySQL
let db;
try {
 db = await mysql.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASS || "",
  database: process.env.DB_NAME, // example05
 });
 console.log("DB pool created");

  // ===================================
  // BẮT ĐẦU NÂNG CẤP CHATBOX
  // ===================================

  // 2. TẠO BẢNG CHAT (NẾU CHƯA TỒN TẠI)
  // Thêm bảng này vào database example05
  const createTableQuery = `
    CREATE TABLE IF NOT EXISTS chat_history (
      message_id INT AUTO_INCREMENT PRIMARY KEY,
      email VARCHAR(255) NOT NULL,
      sender ENUM('user', 'bot') NOT NULL,
      message TEXT NOT NULL,
      timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
  `;
  await db.execute(createTableQuery);
  console.log("Chat history table checked/created.");
  
  // ===================================
  // KẾT THÚC NÂNG CẤP
  // ===================================

} catch (e) {
 console.log("DB not available:", e.message);
 db = null;
}

// ... (Giữ nguyên hàm verifyReturnUrlDebug và normalizeAmount) ...
function verifyReturnUrlDebug(vnpParams, secretKey) {
 // ... (code giữ nguyên)
 const input = {};
 Object.keys(vnpParams).forEach((key) => {
  if (key.startsWith("vnp_")) input[key] = vnpParams[key];
 });

 const secureHash = (input["vnp_SecureHash"] || "").trim();
 delete input["vnp_SecureHash"];
 delete input["vnp_SecureHashType"];

 // ✅ Sắp xếp theo thứ tự alphabet
 const sorted = Object.keys(input)
  .sort()
  .reduce((acc, k) => {
   acc[k] = input[k];
   return acc;
  }, {});

 // ✅ Dùng encodeURIComponent & thay %20 bằng '+'
 const signData = Object.keys(sorted)
  .map((k) => `${k}=${encodeURIComponent(sorted[k])}`)
  .join("&")
  .replace(/%20/g, "+");

 // ✅ Tạo HMAC SHA512
 const hmac = crypto
  .createHmac("sha512", secretKey)
  .update(Buffer.from(signData, "utf-8"))
  .digest("hex");

 // ✅ Kiểm tra khớp chữ ký
 const isVerified = secureHash.toLowerCase() === hmac.toLowerCase();

 return {
  ...vnpParams,
  secureHash,
  debug: { signData, hmac, secretKeyShort: secretKey.slice(0, 6) + "..." },
  isVerified,
  isSuccess: vnpParams["vnp_ResponseCode"] === "00",
  message: isVerified
   ? "✅ Verified OK"
   : "❌ Wrong checksum (expected signature mismatch)",
 };
}
function normalizeAmount(raw) {
 if (!raw) return { ok: false, reason: "missing" };

 // Xóa ký tự không cần thiết (, . khoảng trắng)
 const cleaned = String(raw).replace(/[,.\s]/g, "");
 if (!/^\d+$/.test(cleaned))
  return { ok: false, reason: "not_numeric", raw: cleaned };
 const value = Number(cleaned);

 return { ok: true, amountVND: value, vnpAmount: value };
}

// ... (Giữ nguyên API /create_payment và /payment) ...
app.get("/create_payment", (req, res) => {
 try {
  const rawAmount = req.query.amount ?? req.query.vnp_Amount;
  const email = req.query.email ?? "guest";
  const cartId = req.query.cartId ?? null;
  const clientIp =
   req.headers["x-forwarded-for"] ||
   req.socket.remoteAddress ||
   "127.0.0.1";

  const normalized = normalizeAmount(rawAmount);
  if (!normalized.ok) {
   return res
    .status(400)
    .json({ error: "Số tiền không hợp lệ", reason: normalized.reason });
  }

  const vnpUrl = vnpay.buildPaymentUrl({
   vnp_Amount: normalized.vnpAmount * 1,
   vnp_IpAddr: clientIp,
   vnp_TxnRef: Date.now().toString(),
   vnp_OrderInfo: `Thanh toán giỏ hàng ${cartId ?? "guest"} - ${email}`,
   vnp_ReturnUrl: `http://localhost:${PORT}/payment?email=${encodeURIComponent(email )}&cartId=${encodeURIComponent(cartId ?? "")}`,
  });

  return res.json({ url: vnpUrl });
 } catch (err) {
  console.error("❌ create_payment error:", err);
  return res.status(500).json({ error: "Không thể tạo link VNPay" });
 }
});

app.get("/payment", async (req, res) => {
 try {
  const vnp_Params = req.query;
  console.log("📦 vnpay_return raw:", vnp_Params);

  const verified = verifyReturnUrlDebug(vnp_Params, process.env.VNP_HASH_SECRET);
  console.log("🔐 verifyReturnUrl =>", verified);

  if (!verified.isVerified || !verified.isSuccess) {
   return res.redirect(
    process.env.VNP_RETURN_URL + `?status=failure&message=${encodeURIComponent("Thanh toán thất bại hoặc sai checksum!")}`
   );
  }

  const paidVND = Number(verified.vnp_Amount) / 100;
  const email = req.query.email || "guest";
  const cartId = req.query.cartId || null;
  const paymentId = verified.vnp_TransactionNo;
  const bankCode = verified.vnp_BankCode || "vnpay";

  console.log(`✅ Payment success: ${paidVND} VND, Email: ${email}, Cart: ${cartId}`);

  // ============================
  // 1️⃣ Lưu vào bảng payments
  // ============================
  await db.execute(
   `INSERT INTO payments (payment_id, payment_method)
   VALUES (?, ?)
   ON DUPLICATE KEY UPDATE payment_method = VALUES(payment_method)`,
   [paymentId, bankCode]
  );
  console.log("💾 Payment saved:", paymentId);

  // ============================
  // 2️⃣ Lưu vào bảng orders
  // ============================
  const [orderResult] = await db.execute(
   `INSERT INTO orders (email, order_date, order_status, total_amount, payment_id)
   VALUES (?, NOW(), ?, ?, ?)`,
   [email, "Order Accepted !", paidVND, paymentId]
  );
  const orderId = orderResult.insertId;
  console.log("🧾 Order created:", orderId);

  // ============================
  // 3️⃣ Thêm sản phẩm từ giỏ hàng
  // ============================
  const [cartItems] = await db.execute(
   `SELECT product_id, quantity, product_price, discount FROM cart_items WHERE cart_id = ?`,
   [cartId]
  );

  for (const item of cartItems) {
   await db.execute(
    `INSERT INTO order_items (discount, ordered_product_price, quantity, order_id, product_id)
    VALUES (?, ?, ?, ?, ?)`,
    [
     item.discount || 0,
     item.product_price ,
     item.quantity,
     orderId,
     item.product_id,
    ]
   );
  }
  console.log("✅ Added all order_items");

  // ============================
  // 4️⃣ Xóa giỏ hàng
  // ============================
  await db.execute(`DELETE FROM cart_items WHERE cart_id = ?`, [cartId]);
  console.log("🗑️ Cart cleared.");

  // ============================
  // 5️⃣ Trả kết quả
  // ============================
res.redirect(
 process.env.VNP_RETURN_URL + `?status=success&orderId=${orderId}&amount=${paidVND}&email=${encodeURIComponent(email)}`
); } catch (err) {
  console.error("❌ /payment error:", err);
  res.status(500).send("Đã xảy ra lỗi khi xử lý thanh toán.");

 }
});


// =============================================
// API MỚI CHO GEMINI (ĐÃ NÂNG CẤP CHATBOX)
// =============================================

// 3. API MỚI: Lấy lịch sử chat
// (App sẽ gửi email trong body, theo logic của callNodeApi)
app.post("/chat-history", async (req, res) => {
  const { email } = req.body;
  if (!email) {
    return res.status(400).json({ error: "Email is required" });
  }
  if (!db) {
    return res.status(500).json({ error: "Database not connected" });
  }

  try {
    const [rows] = await db.execute(
      "SELECT sender, message, timestamp FROM chat_history WHERE email = ? ORDER BY timestamp ASC",
      [email]
    );
    res.json(rows);
  } catch (err) {
    console.error("❌ /chat-history error:", err);
    res.status(500).json({ error: "Could not fetch chat history" });
  }
});


// 4. SỬA LẠI API /ask-gemini (Nâng cấp)
app.post("/ask-gemini", async (req, res) => {
  const { prompt, email } = req.body; // Lấy email từ body (do callNodeApi gửi)

  if (!prompt || !email) {
    return res.status(400).json({ error: "Prompt and email are required" });
  }
  if (!db) {
    return res.status(500).json({ error: "Database not connected" });
  }

  try {
    // 4.1. Lưu tin nhắn của USER vào DB
    await db.execute(
      "INSERT INTO chat_history (email, sender, message) VALUES (?, 'user', ?)",
      [email, prompt]
    );

    // 4.2. Query Database (Lấy orders/products)
    let contextData = "";
    if (prompt.includes("đơn hàng") || prompt.includes("order")) {
      const [orders] = await db.execute(
        "SELECT order_id, order_status, total_amount FROM orders WHERE email = ? ORDER BY order_date DESC LIMIT 5",
        [email]
      );
       if (orders.length > 0) {
        contextData = "Dưới đây là lịch sử đơn hàng của người dùng:\n" + 
                      JSON.stringify(orders) + 
                      "\n\n";
      } else {
        contextData = "Người dùng này chưa có đơn hàng nào.\n\n";
      }
    }
    
    // 4.3. Gọi Gemini
    const finalPrompt = `
      Context: ${contextData}
      User Question: ${prompt}
      (You are a helpful e-commerce assistant. Answer the user's question based on the context provided.)
    `;
    
    const geminiApiKey = process.env.GEMINI_API_KEY;
    const geminiApiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-09-2025:generateContent?key=${geminiApiKey}`;

    // 4.4. Gọi API của Gemini (Dùng fetch)
    const apiResponse = await fetch(geminiApiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: finalPrompt }] }],
        systemInstruction: {
          parts: [{ text: "Bạn là một trợ lý ảo hữu ích cho một cửa hàng thương mại điện tử." }]
        }
      })
    });

    if (!apiResponse.ok) {
      const errorData = await apiResponse.json();
      console.error("Gemini API Error:", errorData);
      return res.status(apiResponse.status).json({ error: "Gemini API error", details: errorData });
    }

    const result = await apiResponse.json();
    const botResponse = result.candidates?.[0]?.content?.parts?.[0]?.text;

    if (!botResponse) {
      throw new Error("No text response from Gemini.");
    }

    // 4.5. Lưu tin nhắn của BOT vào DB
    await db.execute(
      "INSERT INTO chat_history (email, sender, message) VALUES (?, 'bot', ?)",
      [email, botResponse]
    );

    // 4.6. Trả lời cho app
    res.json({ response: botResponse });

  } catch (err) {
    console.error("❌ /ask-gemini error:", err);
    res.status(500).json({ error: "Failed to get response from AI" });
  }
});


app.listen(PORT, () =>
 console.log(`VNPay & Gemini server running on http://localhost:${PORT}`)
);