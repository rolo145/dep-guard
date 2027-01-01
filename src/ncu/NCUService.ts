import type { GroupedUpdates, PackageSelection } from "./types";
import type { PromptChoice } from "./PromptChoiceBuilder";
import type { IExecutionContext } from "../context/IExecutionContext";
import { VersionAnalyzer } from "./VersionAnalyzer";
import { PromptChoiceBuilder } from "./PromptChoiceBuilder";
import { NCUConfirmation } from "./NCUConfirmation";
import { NCURegistryService } from "./NCURegistryService";
import { NCURunner } from "./NCURunner";
import { requireRegistry } from "./registry";

export interface NCUGroupingResult {
  grouped: GroupedUpdates;
  choices: PromptChoice[];
}

export class NCUService {
  private readonly context: IExecutionContext;
  private runner: NCURunner;
  private confirmation: NCUConfirmation;
  private registry: NCURegistryService;

  constructor(context: IExecutionContext) {
    this.context = context;
    this.runner = new NCURunner();
    this.confirmation = new NCUConfirmation();
    this.registry = new NCURegistryService(context);
  }

  async loadUpdates(): Promise<Record<string, string>> {
    const spinner = this.confirmation.showQueryingUpdates();
    const updates = await this.runner.loadUpdates();
    spinner.stop();

    // npm-check-updates answers the same when everything is up to date and when it reached nothing.
    const [asked] = Object.entries(this.context.allDependencies).find(([, spec]) => VersionAnalyzer.isRegistrySpec(spec)) ?? [];
    if (asked && Object.keys(updates).length === 0) await requireRegistry(asked);

    return this.leaveOutOtherSources(updates);
  }

  /** Only what the registry has under the dependency's own name can be looked up and installed by that name. */
  private leaveOutOtherSources(updates: Record<string, string>): Record<string, string> {
    const { allDependencies } = this.context;
    const isOwn = (name: string) => name in allDependencies && VersionAnalyzer.isRegistrySpec(allDependencies[name]);

    Object.keys(updates).filter((name) => !isOwn(name)).forEach((name) => this.confirmation.showLeftOut(name, allDependencies[name]));
    return Object.fromEntries(Object.entries(updates).filter(([name]) => isOwn(name)));
  }

  showNoUpdates(): void {
    this.confirmation.showNoUpdates();
  }

  showPotentialUpdates(count: number): void {
    this.confirmation.showPotentialUpdates(count);
  }

  async filterByAge(updates: Record<string, string>): Promise<Record<string, string>> {
    return this.registry.filterUpdatesByAge(updates);
  }

  /** Packages with an update whose age could not be checked, so they were left out */
  get notChecked(): readonly string[] {
    return this.registry.notChecked;
  }

  showNoSafeUpdates(days: number): void {
    if (this.notChecked.length) this.confirmation.showNotChecked(this.notChecked);
    else this.confirmation.showNoSafeUpdates(days);
  }

  showSafeUpdates(count: number): void {
    this.confirmation.showSafeUpdates(count);
  }

  buildChoices(
    updates: Record<string, string>,
    allDependencies: Record<string, string>,
  ): NCUGroupingResult {
    const grouped = VersionAnalyzer.groupByType(updates, allDependencies);
    const maxNameLength = VersionAnalyzer.getMaxPackageNameLength(grouped);
    const choices = new PromptChoiceBuilder(grouped, maxNameLength)
      .addPatchGroup()
      .addMinorGroup()
      .addMajorGroup()
      .build();
    return { grouped, choices };
  }

  showGroupSummary(grouped: GroupedUpdates): void {
    this.confirmation.showGroupSummary(grouped);
  }

  async promptSelection(choices: PromptChoice[]): Promise<PackageSelection[]> {
    return this.confirmation.promptSelection(choices);
  }
}
