import PreviewMailNotificationService from "../service";

it("acknowledges a normal synthetic verification notification without using a transport or returning the payload", async () => {
  const sink = new PreviewMailNotificationService();
  const payload = {
    to: "customer@example.invalid",
    channel: "email",
    template: "email-verification",
    content: { subject: "Verification", text: "synthetic fixture content" },
  };
  expect(await sink.send(payload)).toEqual({});
});
