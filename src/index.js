export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // 1. Get the list of all uploaded files from D1
    if (url.pathname === "/api/files" && request.method === "GET") {
      const { results } = await env.DB.prepare(
        "SELECT * FROM files ORDER BY uploaded_at DESC"
      ).all();
      return Response.json(results);
    }

    // 2. Handle new file uploads to R2 and save the link to D1
    if (url.pathname === "/api/upload" && request.method === "POST") {
      const formData = await request.formData();
      const file = formData.get("file");

      if (!file) {
        return new Response("No file uploaded", { status: 400 });
      }

      // Create a unique filename and save the actual file to R2
      const uniqueName = `${Date.now()}-${file.name}`;
      await env.BUCKET.put(uniqueName, file.stream(), {
        httpMetadata: { contentType: file.type },
      });

      // Replace YOUR_R2_PUBLIC_URL with your bucket's public r2.dev link
      const fileUrl = `https://YOUR_R2_PUBLIC_URL/${uniqueName}`;

      // Save the filename and public link into your D1 database
      await env.DB.prepare(
        "INSERT INTO files (filename, file_url) VALUES (?, ?)"
      )
        .bind(file.name, fileUrl)
        .run();

      return Response.json({ success: true, filename: file.name, url: fileUrl });
    }

    // 3. Serve your dashboard HTML/CSS/JS for all other requests
    return env.ASSETS.fetch(request);
  },
};
