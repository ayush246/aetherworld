// Linting: TypeScript rules that know the types, and Angular's own rules for components and templates.
import js from '@eslint/js';
import angular from 'angular-eslint';
import { defineConfig } from 'eslint/config';
import ts from 'typescript-eslint';

export default defineConfig(
  { ignores: ['dist*/', '.angular/', 'node_modules/', 'public/', 'data/', 'tools/blender/'] },
  {
    files: ['src/**/*.ts'],
    extends: [js.configs.recommended, ts.configs.recommendedTypeChecked, ts.configs.stylisticTypeChecked, angular.configs.tsRecommended],
    processor: angular.processInlineTemplates,
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      // An empty setting or name counts as none, so `||` is meant.
      '@typescript-eslint/prefer-nullish-coalescing': ['error', { ignorePrimitives: { string: true } }],
      // Saved records must be `type`s to fit loosely typed ones; an interface never does.
      '@typescript-eslint/consistent-type-definitions': 'off',
      '@typescript-eslint/no-empty-function': ['error', { allow: ['methods'] }],
    },
  },
  {
    // Tests poke at raw JSON and stand in for things that answer later.
    files: ['src/**/*.spec.ts'],
    rules: Object.fromEntries(['no-unsafe-assignment', 'no-unsafe-member-access', 'no-unsafe-argument', 'no-unsafe-return', 'require-await'].map((r) => [`@typescript-eslint/${r}`, 'off'])),
  },
  { files: ['src/**/*.html'], extends: [angular.configs.templateRecommended, angular.configs.templateAccessibility] },
);
