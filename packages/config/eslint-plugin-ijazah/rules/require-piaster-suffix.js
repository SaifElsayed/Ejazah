// money/require-piaster-suffix  ->  R-MONEY-2  (typeAware)
//
// R-MONEY-2: never name a money variable without the `_piasters` suffix (`price` is forbidden;
// `price_piasters` is required) (FR-014). The suffix makes an amount visible at every call site
// and traces a name from the database column to the code without translation (ERD section 0).
// The contract row is "an identifier whose resolved type is money but whose name lacks the
// suffix": the name alone cannot tell whether `price` is money, so this rule asks the program what
// the identifier's type is (research R-10) and only then reads the name.
//
// DECISION (T045) — the suffix is the constitution's literal `_piasters`, snake_case and
// case-sensitive, the spelling of the database columns (note under T045 and T131). `amountPiasters`
// and a bare `piasters` are refused by this rule; `price_piasters` and `gross_piasters` pass. A
// name that is exactly `_piasters` is refused too (2026-10-05): a suffix needs something to be the
// suffix of, and that name says nothing about which amount it holds.
//
// DECISION (T045) — which identifiers. Declared names only, each checked against its declared
// type rather than a narrowed one: variable declarators (destructured bindings included),
// parameters of every function, method, arrow, declared function and signature (destructured
// bindings and constructor parameter properties included), class property definitions, and
// interface and type-literal property signatures. Since 2026-10-05 (reviews of PR #27) also the
// two names that reach a response without ever being a variable: an object-literal property whose
// key is written out (not computed, not shorthand) and whose value's type is money, so
// `({ price: price_piasters })` is refused on `price`; and a getter, in a class, an object literal
// or an interface, read by its return type. Since the second review of PR #27 also an
// auto-accessor field (`accessor price: Piasters`, abstract too); a setter, in the same three
// places, read by the type of the value it takes, so `set price(v: Piasters)` is refused with or
// without a getter (a getter-setter pair is refused once for each accessor); and the name an
// export gives an amount, so `export { price_piasters as price }` is refused on `price`, unless
// the export keeps the local name, already checked where it was declared, or is the module's
// `default`, which is not a name. A shorthand property repeats a name that was already checked
// where it was declared. A reference is not a declaration: narrowing `candidate: number` to an
// amount inside an `if` (as `packages/money/src/index.spec.ts` does) names nothing new and stays
// silent. Function names are not checked — a function returning an amount is not a money
// variable. Not covered, deliberately: tuple labels (`[gross: Piasters, fee: Piasters]`) and index
// signatures, which name a position or a key type rather than one amount.
//
// DECISION (T045) — "a money variable" is one amount. A value is money when `isMoneyType` in
// `../types.js` says so (the branded intersection, optionally nullable, recognised by its
// unique-symbol key, a type parameter read through its constraint so `value: T` with `T extends
// Piasters` is an amount; shared with `money/no-arithmetic-outside-package`, T044). An array or
// other collection of amounts is deliberately not in scope. The rule applies everywhere,
// `packages/money` included, because the constitution names no exemption for R-MONEY-2.
//
// 006:T053 (ADR 0031 D1) — three kinds of amount, each with its own suffix: `_piasters` for pounds,
// `_usd_cents` for what is typed in dollars, `_minor` for a student's own currency. An amount under
// another kind's suffix is refused as one with none is, since a wrong suffix says the wrong currency.
// The kinds and their suffixes are `MONEY_BRANDS` in `../types.js`.
const { defineRule } = require('../rule');
const { moneySuffixesOf, requireProgram } = require('../types');

const RULE_ID = 'money/require-piaster-suffix';

const MESSAGE_OF = {
  _piasters: 'missingSuffix',
  _usd_cents: 'missingUsdCentsSuffix',
  _minor: 'missingMinorSuffix',
};

// Every node whose `params` declare parameters, whether or not it has a body.
const FUNCTION_LIKE = [
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunctionExpression',
  'TSDeclareFunction',
  'TSEmptyBodyFunctionExpression',
  'TSMethodSignature',
  'TSFunctionType',
  'TSConstructorType',
  'TSCallSignatureDeclaration',
  'TSConstructSignatureDeclaration',
];

/** The identifiers a binding pattern declares, however deeply it destructures. */
function declaredIdentifiers(pattern) {
  if (pattern === null || pattern === undefined) return [];
  switch (pattern.type) {
    case 'Identifier':
      return [pattern];
    case 'AssignmentPattern':
      return declaredIdentifiers(pattern.left);
    case 'RestElement':
      return declaredIdentifiers(pattern.argument);
    case 'ArrayPattern':
      return pattern.elements.flatMap(declaredIdentifiers);
    case 'ObjectPattern':
      return pattern.properties.flatMap((property) =>
        property.type === 'RestElement'
          ? declaredIdentifiers(property.argument)
          : declaredIdentifiers(property.value),
      );
    case 'TSParameterProperty':
      return declaredIdentifiers(pattern.parameter);
    default:
      return [];
  }
}

/** The name a property key declares, or null when it is computed. */
function propertyName(node) {
  if (node.computed) return null;
  const { key } = node;
  if (key.type === 'Identifier' || key.type === 'PrivateIdentifier') return key.name;
  if (key.type === 'Literal' && typeof key.value === 'string') return key.value;
  return null;
}

module.exports = defineRule({
  constitutionId: 'R-MONEY-2',
  description: 'Requires the suffix of its kind on a name whose type is an amount of money',
  messages: {
    // Written without the identifier; `defineRule` appends it (FR-011).
    missingSuffix:
      "'{{name}}' holds a piaster amount, so its name must end with _piasters (price_piasters, not price).",
    missingUsdCentsSuffix:
      "'{{name}}' holds US cents, so its name must end with _usd_cents (price_usd_cents, not price).",
    missingMinorSuffix:
      "'{{name}}' holds an amount in a student's own currency, so its name must end with _minor (charged_minor, not charged).",
  },
  create(context) {
    const program = requireProgram(context, RULE_ID);

    /** `nameNode` is what gets reported; `typedNode` is what holds the type, the name itself by default. */
    function check(nameNode, name, typedNode = nameNode) {
      const suffixes = moneySuffixesOf(program.typeOf(typedNode), program.checker);
      const [first] = suffixes;
      if (first === undefined) return;
      if (suffixes.some((suffix) => name.endsWith(suffix) && name.length > suffix.length)) return;
      context.report({ node: nameNode, messageId: MESSAGE_OF[first], data: { name } });
    }

    function checkBindings(pattern) {
      for (const identifier of declaredIdentifiers(pattern)) check(identifier, identifier.name);
    }

    function checkProperty(node) {
      const name = propertyName(node);
      if (name !== null) check(node.key, name);
    }

    /**
     * A getter or a setter is named like a property: a getter typed by what it returns, which is
     * its key's type, a setter by the value it takes. `params` are the accessor's parameters.
     */
    function checkAccessor(node, params) {
      if (node.kind === 'get') {
        checkProperty(node);
        return;
      }
      const [value] = params;
      const name = propertyName(node);
      if (node.kind === 'set' && value !== undefined && name !== null) check(node.key, name, value);
    }

    /** A class member: a method's own name is not checked, a getter's and a setter's are. */
    function checkClassMethod(node) {
      checkAccessor(node, node.value.params);
    }

    /** An object-literal member: an accessor by its type, a written-out key by its value's type. */
    function checkLiteralMember(node) {
      if (node.kind === 'get' || node.kind === 'set') {
        checkAccessor(node, node.value.params);
        return;
      }
      if (node.kind !== 'init' || node.method || node.shorthand) return;
      const name = propertyName(node);
      if (name !== null) check(node.key, name, node.value);
    }

    /** `export { price_piasters as price }`: the name another file imports must carry it too. */
    function checkExportedName(node) {
      const { exported, local } = node;
      const name = exported.type === 'Identifier' ? exported.name : String(exported.value);
      const localName = local.type === 'Identifier' ? local.name : String(local.value);
      if (name === localName || name === 'default') return;
      check(exported, name, local);
    }

    const listeners = {
      VariableDeclarator: (node) => checkBindings(node.id),
      PropertyDefinition: checkProperty,
      TSAbstractPropertyDefinition: checkProperty,
      AccessorProperty: checkProperty,
      TSAbstractAccessorProperty: checkProperty,
      TSPropertySignature: checkProperty,
      MethodDefinition: checkClassMethod,
      TSAbstractMethodDefinition: checkClassMethod,
      'ObjectExpression > Property': checkLiteralMember,
      ExportSpecifier: checkExportedName,
    };
    for (const type of FUNCTION_LIKE) {
      listeners[type] = (node) => node.params.forEach(checkBindings);
    }
    // An interface accessor is a method signature: its parameters above, its own name here.
    listeners.TSMethodSignature = (node) => {
      node.params.forEach(checkBindings);
      checkAccessor(node, node.params);
    };
    return listeners;
  },
});
