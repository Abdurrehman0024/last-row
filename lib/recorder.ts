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
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        resolve(new Blob(chunks, { type: recorder.mimeType }));
      };
      recorder.stop();
    });
}
