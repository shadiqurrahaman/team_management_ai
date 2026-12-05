import { describe, expect, it } from "vitest";
import {
  exactTarget,
  findMembership,
  importTarget,
  normalizeEmail,
  requireOwner,
  siteIdFromName,
  validateMember,
  viewScope,
} from "../lib/auth/access";
import { AccessDeniedError, InvalidInputError } from "../lib/errors";
import type { Membership, Role, Site } from "../lib/types";

const SITES: Site[] = [
  { id: "gulshan", name: "Gulshan" },
  { id: "dhanmondi", name: "Dhanmondi" },
  { id: "mirpur", name: "Mirpur" },
];

const member = (role: Role, siteIds: string[]): Membership => ({
  tenantId: "pharmacy-a",
  tenantName: "MediDemo Pharmacy",
  role,
  sites: role === "owner" ? SITES : SITES.filter((site) => siteIds.includes(site.id)),
});

const owner = member("owner", []);
const area = member("area_manager", ["gulshan", "dhanmondi"]);
const mirpur = member("branch_manager", ["mirpur"]);

describe("findMembership", () => {
  it("refuses a company the user is not in", () => {
    expect(findMembership([owner], "pharmacy-a")).toBe(owner);
    expect(() => findMembership([owner], "pharmacy-b")).toThrow(AccessDeniedError);
  });
});

describe("viewScope", () => {
  it("gives an owner every branch", () => {
    expect(viewScope(owner)).toEqual({ tenantId: "pharmacy-a", allSites: true, siteIds: [] });
  });

  it("gives a manager only their own branches", () => {
    expect(viewScope(area)).toEqual({ tenantId: "pharmacy-a", allSites: false, siteIds: ["gulshan", "dhanmondi"] });
    expect(viewScope(mirpur)).toEqual({ tenantId: "pharmacy-a", allSites: false, siteIds: ["mirpur"] });
  });

  it("narrows to one chosen branch", () => {
    expect(viewScope(owner, "mirpur")).toEqual({ tenantId: "pharmacy-a", allSites: false, siteIds: ["mirpur"] });
    expect(viewScope(area, "dhanmondi").siteIds).toEqual(["dhanmondi"]);
  });

  it("refuses a branch the user does not have", () => {
    expect(() => viewScope(mirpur, "gulshan")).toThrow(AccessDeniedError);
    expect(() => viewScope(area, "mirpur")).toThrow(AccessDeniedError);
    expect(() => viewScope(owner, "agrabad")).toThrow(AccessDeniedError);
  });
});

describe("importTarget", () => {
  it("sends an owner's data to the whole company unless a branch is chosen", () => {
    expect(importTarget(owner)).toEqual({ siteId: null, scope: { tenantId: "pharmacy-a", allSites: true, siteIds: [] } });
    expect(importTarget(owner, "gulshan")).toEqual({
      siteId: "gulshan",
      scope: { tenantId: "pharmacy-a", allSites: false, siteIds: ["gulshan"] },
    });
  });

  it("sends a branch manager's data to their branch", () => {
    expect(importTarget(mirpur).siteId).toBe("mirpur");
    expect(importTarget(mirpur).scope.allSites).toBe(false);
  });

  it("makes a manager with several branches choose one", () => {
    expect(() => importTarget(area)).toThrow("Choose one branch to add data to.");
    expect(importTarget(area, "dhanmondi").scope.siteIds).toEqual(["dhanmondi"]);
  });

  it("refuses a branch the user does not have", () => {
    expect(() => importTarget(mirpur, "gulshan")).toThrow(AccessDeniedError);
  });
});

describe("exactTarget", () => {
  it("lets only an owner change whole-company data", () => {
    expect(exactTarget(owner, null).siteId).toBeNull();
    expect(() => exactTarget(area, null)).toThrow(AccessDeniedError);
    expect(() => exactTarget(mirpur, null)).toThrow(AccessDeniedError);
  });

  it("allows the user's own branch only", () => {
    expect(exactTarget(mirpur, "mirpur").siteId).toBe("mirpur");
    expect(() => exactTarget(mirpur, "dhanmondi")).toThrow(AccessDeniedError);
  });
});

describe("requireOwner", () => {
  it("refuses managers", () => {
    expect(() => requireOwner(owner)).not.toThrow();
    expect(() => requireOwner(area)).toThrow(AccessDeniedError);
  });
});

describe("validateMember", () => {
  const input = (role: Role, siteIds: string[], email = " New@MediDemo.Example ") => ({ email, name: " Ann ", role, siteIds });

  it("cleans the email and name, and gives an owner no branch list", () => {
    expect(validateMember(input("owner", ["gulshan"]), SITES)).toEqual({
      email: "new@medidemo.example",
      name: "Ann",
      role: "owner",
      siteIds: [],
    });
  });

  it("needs at least one branch for an area manager", () => {
    expect(() => validateMember(input("area_manager", []), SITES)).toThrow(InvalidInputError);
    expect(validateMember(input("area_manager", ["gulshan", "mirpur", "gulshan"]), SITES).siteIds).toEqual(["gulshan", "mirpur"]);
  });

  it("needs exactly one branch for a branch manager", () => {
    expect(() => validateMember(input("branch_manager", []), SITES)).toThrow(InvalidInputError);
    expect(() => validateMember(input("branch_manager", ["gulshan", "mirpur"]), SITES)).toThrow(InvalidInputError);
    expect(validateMember(input("branch_manager", ["mirpur"]), SITES).siteIds).toEqual(["mirpur"]);
  });

  it("refuses unknown branches, roles and bad emails", () => {
    expect(() => validateMember(input("branch_manager", ["agrabad"]), SITES)).toThrow("Unknown branch.");
    expect(() => validateMember(input("admin" as Role, []), SITES)).toThrow(InvalidInputError);
    expect(() => validateMember(input("owner", [], "not-an-email"), SITES)).toThrow(InvalidInputError);
  });
});

describe("normalizeEmail", () => {
  it("lower-cases and trims, or returns null", () => {
    expect(normalizeEmail("  Owner@MediDemo.Example ")).toBe("owner@medidemo.example");
    expect(normalizeEmail("owner@medidemo")).toBeNull();
    expect(normalizeEmail("two words@x.example")).toBeNull();
  });
});

describe("siteIdFromName", () => {
  it("turns a branch name into a safe id without commas", () => {
    expect(siteIdFromName("Gulshan Branch")).toBe("gulshan-branch");
    expect(siteIdFromName("  Café, Road 7! ")).toBe("cafe-road-7");
    expect(siteIdFromName("গুলশান")).toBe("");
  });
});
