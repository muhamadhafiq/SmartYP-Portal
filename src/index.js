export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // 1. Get list of uploaded files from D1
    if (url.pathname === "/api/files" && request.method === "GET") {
      const { results } = await env.DB.prepare(
        "SELECT id, filename, uploaded_at FROM files ORDER BY uploaded_at DESC"
      ).all();

      const files = results.map((row) => ({
        ...row,
        file_url: `/api/download/${row.id}`,
      }));
      return Response.json(files);
    }

    // 2. Upload file directly into D1
    if (url.pathname === "/api/upload" && request.method === "POST") {
      const formData = await request.formData();
      const file = formData.get("file");

      if (!file) return new Response("No file uploaded", { status: 400 });
      if (file.size > 1500000) {
        return new Response("File too large (max 1.5 MB for D1)", { status: 413 });
      }

      const bytes = new Uint8Array(await file.arrayBuffer());
      let binary = "";
      for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      const base64Data = btoa(binary);

      await env.DB.prepare(
        "INSERT INTO files (filename, content_type, file_data) VALUES (?, ?, ?)"
      )
        .bind(file.name, file.type || "application/octet-stream", base64Data)
        .run();

      return Response.json({ success: true });
    }

    // 3. Download/view any uploaded file from D1
    if (url.pathname.startsWith("/api/download/") && request.method === "GET") {
      const id = url.pathname.split("/").pop();
      const row = await env.DB.prepare(
        "SELECT filename, content_type, file_data FROM files WHERE id = ?"
      )
        .bind(id)
        .first();

      if (!row) return new Response("File not found", { status: 404 });

      const binary = atob(row.file_data);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }

      return new Response(bytes, {
        headers: {
          "Content-Type": row.content_type,
          "Content-Disposition": `inline; filename="${row.filename}"`,
        },
      });
    }

    // 4. Serve your dashboard HTML
    return env.ASSETS.fetch(request);
  },
};
