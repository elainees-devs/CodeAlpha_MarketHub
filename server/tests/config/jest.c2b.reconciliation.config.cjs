module.exports = {
  rootDir: require("path").resolve(__dirname, "../.."),
  testEnvironment: "node",
  transform: {
    "^.+\\.(ts|tsx)$": ["ts-jest", { tsconfig: "<rootDir>/tsconfig.json" }],
  },
  testMatch: ["<rootDir>/tests/c2b/reconciliation.test.ts"],
};
