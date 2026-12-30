export default {
  name: "community-workflows",
  version: "1.0.0",
  description:
    "Reminders, group announcements, events, reports and saved answers",
  commands: [
    {
      name: "remind",
      description: "Set a personal reminder: remind in 2h <text>",
    },
    {
      name: "announce",
      groupOnly: true,
      description: "Schedule a group announcement or list and cancel jobs",
    },
    {
      name: "event",
      groupOnly: true,
      description: "Create, view, cancel and RSVP to group events",
    },
    {
      name: "modreport",
      groupOnly: true,
      description: "Reply to a group message to submit a report and reason",
    },
    {
      name: "rules",
      groupOnly: true,
      description: "Read group rules or manage them as an admin",
    },
    {
      name: "faq",
      groupOnly: true,
      description: "Read or manage named group FAQs",
    },
    {
      name: "savedreply",
      groupOnly: true,
      description: "Read or manage saved group replies",
    },
  ],
  async run({ command, communityWorkflow, interactive, show, reply }) {
    const result = await communityWorkflow();
    // Screens have a title; short confirmations and hints don't.
    if (show && /^\S+ \*/u.test(result.text)) {
      const { text, ...options } = result;
      return show(
        ["remind", "announce", "event"].includes(command) ? "clock" : "group",
        text,
        options,
      );
    }
    return interactive && (result.buttons?.length || result.sections?.length)
      ? interactive(result)
      : reply(result.text);
  },
};
