import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname,
});

// A display utility in a drawer's className replaces its `flex`, so its content cannot scroll (MM-052).
const drawerDisplayClass = String.raw`(^|\s)(block|inline|inline-block|grid|inline-grid|contents)(\s|$)`;
const drawerClassName = 'JSXOpeningElement[name.name=/Drawer$|^DrawerContent$/] > JSXAttribute[name.name="className"]';
const drawerDisplayMessage = "This class replaces the drawer's flex, so its content cannot scroll. Pass only md:hidden.";

const eslintConfig = [
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", {
        "argsIgnorePattern": "^_",
        "varsIgnorePattern": "^_",
        "caughtErrorsIgnorePattern": "^_"
      }],
      "no-restricted-syntax": ["error",
        {
          selector: `${drawerClassName} Literal[value=/${drawerDisplayClass}/]`,
          message: drawerDisplayMessage
        },
        {
          selector: `${drawerClassName} TemplateElement[value.raw=/${drawerDisplayClass}/]`,
          message: drawerDisplayMessage
        }
      ]
    }
  }
];

export default eslintConfig;
