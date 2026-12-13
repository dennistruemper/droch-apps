import {
  expect,
  type Browser,
  type BrowserContext,
  type Fixtures,
  type Page,
} from "@playwright/test";

export type CspViolation = {
  page: string;
  directive: string;
  blocked: string;
  /** Empty for code a test evaluated, such as axe-core parsing imported stylesheets. */
  source: string;
};

export type CspViolations = CspViolation[];

const marker = "content-security-policy-violation ";

function watch(context: BrowserContext, violations: CspViolations) {
  const record = (page: Page) => {
    page.on("console", (message) => {
      const text = message.text();

      if (text.startsWith(marker))
        violations.push({ page: page.url(), ...JSON.parse(text.slice(marker.length)) });
    });
  };

  context.pages().forEach(record);
  context.on("page", record);

  return context.addInitScript((prefix) => {
    document.addEventListener(
      "securitypolicyviolation",
      (event) =>
        console.error(
          prefix +
            JSON.stringify({
              directive: event.effectiveDirective,
              blocked: event.blockedURI,
              source: event.sourceFile ? `${event.sourceFile}:${event.lineNumber}` : "",
            }),
        ),
      true,
    );
  }, marker);
}

/**
 * Fails a test when served code violates the Content-Security-Policy, in the default
 * context and in contexts a test creates for further players. All reported
 * violations, including those of test-evaluated code, stay available to the test.
 */
export const contentSecurityPolicyFixtures: Fixtures<
  { cspViolations: CspViolations },
  {},
  { context: BrowserContext },
  { browser: Browser }
> = {
  cspViolations: [
    async ({ context, browser }, use) => {
      const violations: CspViolations = [];
      await watch(context, violations);
      const newContext = browser.newContext.bind(browser);

      browser.newContext = async (...args) => {
        const created = await newContext(...args);
        await watch(created, violations);

        return created;
      };

      try {
        await use(violations);
      } finally {
        browser.newContext = newContext;
      }

      expect(
        violations.filter(({ source }) => source),
        "Content-Security-Policy violations",
      ).toEqual([]);
    },
    { auto: true },
  ],
};
