export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);

      // 1. Get list of uploaded files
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

      // 2. Start a new upload record
      if (url.pathname === "/api/upload/init" && request.method === "POST") {
        const { filename, contentType, totalChunks } = await request.json();
        const res = await env.DB.prepare(
          "INSERT INTO files (filename, content_type, total_chunks) VALUES (?, ?, ?)"
        )
          .bind(filename, contentType || "text/csv", totalChunks)
          .run();

        return Response.json({ fileId: res.meta.last_row_id });
      }

      // 3. Save each 500 KB chunk from the browser
      if (url.pathname === "/api/upload/chunk" && request.method === "POST") {
        const { fileId, chunkIndex, chunkData } = await request.json();
        await env.DB.prepare(
          "INSERT INTO file_chunks (file_id, chunk_index, chunk_data) VALUES (?, ?, ?)"
        )
          .bind(fileId, chunkIndex, chunkData)
          .run();

        return Response.json({ success: true });
      }

      // 4. Download/stitch chunks back together
      if (url.pathname.startsWith("/api/download/") && request.method === "GET") {
        const id = url.pathname.split("/").pop();
        const meta = await env.DB.prepare(
          "SELECT filename, content_type, total_chunks FROM files WHERE id = ?"
        )
          .bind(id)
          .first();

        if (!meta) return new Response("File not found", { status: 404 });

        const db = env.DB;
        const stream = new ReadableStream({
          async start(controller) {
            for (let i = 0; i < meta.total_chunks; i++) {
              const chunk = await db.prepare(
                "SELECT chunk_data FROM file_chunks WHERE file_id = ? AND chunk_index = ?"
              )
                .bind(id, i)
                .first();

              if (chunk) {
                const binary = atob(chunk.chunk_data);
                const bytes = new Uint8Array(binary.length);
                for (let j = 0; j < binary.length; j++) {
                  bytes[j] = binary.charCodeAt(j);
                }
                controller.enqueue(bytes);
              }
            }
            controller.close();
          },
        });

        return new Response(stream, {
          headers: {
            "Content-Type": meta.content_type,
            "Content-Disposition": `attachment; filename="${meta.filename}"`,
          },
        });
      }

      // 5. Serve your dashboard webpage
      return env.ASSETS.fetch(request);
    } catch (err) {
      return new Response(err.message || "Server error", { status: 500 });
    }
  },
};
