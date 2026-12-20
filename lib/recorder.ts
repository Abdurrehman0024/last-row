export async function startRecording(preview: HTMLVideoElement) {
  // Phones even out volume by default, which hides how the student really sounds.
  const audio = { autoGainControl: false, noiseSuppression: false, echoCancellation: false };
  const stream = await navigator.mediaDevices
    .getUserMedia({ audio, video: { facingMode: "user" } })
    .catch(() => navigator.mediaDevices.getUserMedia({ audio })); // camera refused: audio only
  preview.srcObject = stream;

  const mimeType = ["audio/webm;codecs=opus", "audio/mp4"].find((t) => MediaRecorder.isTypeSupported(t));
  const recorder = new MediaRecorder(new MediaStream(stream.getAudioTracks()), mimeType ? { mimeType } : {});
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => chunks.push(e.data);
  recorder.start(1000);

  return () =>
    new Promise<Blob>((resolve) => {
      const finish = () => {
        stream.getTracks().forEach((t) => t.stop());
        resolve(new Blob(chunks, { type: recorder.mimeType || mimeType || "" }));
      };
      // The browser may already have stopped it (mic taken away, phone locked): keep what we have.
      if (recorder.state === "inactive") return finish();
      recorder.onstop = finish;
      recorder.stop();
    });
}
