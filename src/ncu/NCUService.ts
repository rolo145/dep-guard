import type { GroupedUpdates, PackageSelection } from "./types";
import type { PromptChoice } from "./PromptChoiceBuilder";
import type { IExecutionContext } from "../context/IExecutionContext";
import { VersionAnalyzer } from "./VersionAnalyzer";
import { PromptChoiceBuilder } from "./PromptChoiceBuilder";
import { NCUConfirmation } from "./NCUConfirmation";
import { NCURegistryService } from "./NCURegistryService";
import { getSpecs } from "../context/PackageJsonReader";
import { NCURunner } from "./NCURunner";
import { CLIError } from "../errors";
import { REGISTRY_TIMEOUT_MS } from "../constants/network";
import { askNpm, hasNpmSetting } from "../utils/npm";

export interface NCUGroupingResult {
  grouped: GroupedUpdates;
  choices: PromptChoice[];
}

export class NCUService {
  private readonly context: IExecutionContext;
  private runner: NCURunner;
  private confirmation: NCUConfirmation;
  private registry: NCURegistryService;
  private unanswered: string[] = [];

  constructor(context: IExecutionContext) {
    this.context = context;
    this.runner = new NCURunner();
    this.confirmation = new NCUConfirmation();
    this.registry = new NCURegistryService(context);
  }

  async loadUpdates(): Promise<Record<string, string>> {
    const specs = getSpecs(this.context.raw);
    const own = new Set(specs.filter(([, spec]) => VersionAnalyzer.isRegistrySpec(spec)).map(([name]) => name));
    const outside = new Map(specs.filter(([, spec]) => !VersionAnalyzer.isRegistrySpec(spec)));
    const spinner = this.confirmation.showQueryingUpdates();
    const { updates, answered } = await this.runner.loadUpdates((name) => own.has(name) && !outside.has(name));
    spinner.stop();

    const asked = Object.entries(this.context.allDependencies).filter(([, spec]) => VersionAnalyzer.isRegistrySpec(spec) && VersionAnalyzer.hasVersion(spec)).map(([name]) => name);
    this.unanswered = this.leaveOutHeldBack(asked.filter((name) => !answered.has(name)));
    if (asked.length && this.unanswered.length === asked.length) {
      throw new CLIError("The npm registry didn't answer, so it isn't known whether there are updates");
    }
    if (this.unanswered.length) this.confirmation.showUnanswered(this.unanswered);

    outside.forEach((spec, name) => this.confirmation.showLeftOut(name, spec));
    return this.leaveOutOtherSources(updates);
  }

  /**
   * With npm's own min-release-age npm-check-updates says nothing about a package whose version is younger than that.
   * It is not a failure, so those the registry does answer about are left out.
   */
  private leaveOutHeldBack(names: string[]): string[] {
    if (!names.length || !hasNpmSetting(["min-release-age"])) return names;

    const limits = ["--fetch-retries=0", `--fetch-timeout=${REGISTRY_TIMEOUT_MS}`];
    let failures = 0;
    return names.filter((name) => {
      const isAnswered = failures < 2 && askNpm(["view", ...limits, "--", name, "version"]) !== null;
      if (!isAnswered) failures += 1;
      return !isAnswered;
    });
  }

  /** Only what the registry has under the dependency's own name can be looked up and installed by that name. */
  private leaveOutOtherSources(updates: Record<string, string>): Record<string, string> {
    const { allDependencies } = this.context;
    const isOwn = (name: string) => name in allDependencies && VersionAnalyzer.isRegistrySpec(allDependencies[name]);

    Object.keys(updates).filter((name) => !isOwn(name)).forEach((name) => this.confirmation.showLeftOut(name, allDependencies[name]));
    return Object.fromEntries(Object.entries(updates).filter(([name]) => isOwn(name)));
  }

  showNoUpdates(): void {
    this.confirmation.showNoUpdates(this.unanswered.length > 0);
  }

  showPotentialUpdates(count: number): void {
    this.confirmation.showPotentialUpdates(count);
  }

  async filterByAge(updates: Record<string, string>): Promise<Record<string, string>> {
    return this.registry.filterUpdatesByAge(updates);
  }

  /** Packages with no answer whether there is an update, or how old it is */
  get notChecked(): readonly string[] {
    return [...this.unanswered, ...this.registry.notChecked];
  }

  showNoSafeUpdates(days: number): void {
    if (this.registry.notChecked.length) this.confirmation.showNotChecked(this.registry.notChecked);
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
