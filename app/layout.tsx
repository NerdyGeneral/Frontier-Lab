import type { Metadata } from "next";
import "./globals.css";
import "./studio.css";
import "./system-workspace.css";
import "./synthetic-data.css";
import "./release-desk.css";
import "./campus.css";
import "./studio-opening.css";
import "./studio-journey.css";
import "./studio-results.css";
import "./studio-staffing.css";
import "./studio-navigation.css";
import "./studio-dark.css";
import "./studio-desktop-chrome.css";
import "./studio-desktop.css";
import "./studio-data-desktop.css";
import "./studio-decision-layout.css";
import "./training-flow.css";
import "./studio-task-navigation.css";
import "./campaign-origins.css";
import "./model-development-charts.css";
import "./model-designer.css";
import "./training-studio.css";
import "./model-workspace.css";
import "./data-catalog.css";
import "./strategy-development.css";
import "./ai-systems.css";
import "./connected-company.css";
import "./workflow-refinement.css";
import "./model-development-workspace.css";
import "./capacity-forecast-workspace.css";
import "./training-studio-curriculum.css";
import "./training-studio-character.css";
import "./product-management-workspace.css";
import "./resource-planner-workspace.css";
import "./focused-workspaces.css";
import "./focused-service-workspaces.css";
import "./operations-workspace.css";
import "./chips-workspace.css";
import "./business-management-workspace.css";
import "./workload-evidence.css";
import "./finance-workspace.css";
import "./market-workspace.css";
import "./models-workspace.css";
import "./workspace-density.css";
import "./desktop-fit.css";
import "./research-desktop.css";
import "./data-workspace.css";
import "./training-desktop-workspace.css";
import "./synthetic-workspace.css";
import "./applied-research-workspace.css";
import "./chips-bounded-workspace.css";
import "./appliance-workspace.css";
import "./campus-desktop.css";
import "./company-journal-workspace.css";
import "./product-desktop-workspace.css";
import "./guardrail-workspace.css";
import "./product-release-workspace.css";
import "./cash-crisis.css";
import "./lazy-panels.css";
import "./training-studio-experimental.css";
import "./expansion-finance-trust.css";
import "./expansion-fleet.css";
import "./expansion-research-eras.css";
import "./expansion-industry.css";
import "./expansion-governance.css";
import "./capacity-screen.css";
import "./develop-page.css";
import "./screen-tabs.css";
import "./operations-sections.css";
import "./discoveries.css";
import "./company-world-pages.css";
import "./offers-screen.css";
import "./models-screen.css";
import "./fit-shell.css";
import "./fit-silicon.css";
import "./fit-operations.css";
import "./fit-projects.css";
import "./fit-products-research.css";
import "./fit-company-world.css";
import "./company-hq.css";

export const metadata: Metadata = {
  title: "Frontier Lab - AI Company Strategy",
  description: "Build an AI company in a living isometric studio. Prepare data, train and evaluate models, hire your team, and serve your first paid customers. Studio and Classic share one campaign.",
  metadataBase: new URL("https://frontier-lab.nerdygeneral.chatgpt.site"),
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
