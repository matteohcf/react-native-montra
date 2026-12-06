import type { Measurable } from './screen';

type Props = Record<string, unknown>;
type Fiber = {
  child?: Fiber;
  sibling?: Fiber;
  alternate?: Fiber;
  return?: Fiber;
  memoizedProps?: Props;
  stateNode?: { canonical?: { currentProps?: Props; publicInstance?: Measurable }; current?: Fiber };
};

// The copy of `start` in the committed tree: either copy of a fiber can be the stale one, and stale
// composite props hold handlers from an older render.
function committed(start: Fiber): Fiber | undefined {
  let top = start;
  while (top.return) top = top.return;
  const stack = [top.stateNode?.current];
  while (stack.length) {
    const fiber = stack.pop();
    if (!fiber) continue;
    if (fiber.stateNode === start.stateNode) return fiber;
    stack.push(fiber.sibling, fiber.child);
  }
  return undefined;
}

// No harness API presses buttons or fires accessibility actions, so tests reach a control's props through
// React's fiber tree, below `root`. Host views answer with their current props, what native would call.
function* fibersBelow(root: Measurable): Generator<{ props: Props; fiber: Fiber }> {
  const handle = (root as unknown as { __internalInstanceHandle?: Fiber }).__internalInstanceHandle;
  const start = handle && committed(handle);
  if (!start) throw new Error('root view is not mounted');
  const stack: Fiber[] = start.child ? [start.child] : [];
  while (stack.length) {
    const fiber = stack.pop()!;
    const props = fiber.stateNode?.canonical?.currentProps ?? fiber.memoizedProps;
    if (props) yield { props, fiber };
    for (const next of [fiber.sibling, fiber.child]) if (next) stack.push(next);
  }
}

function fiberBelow(
  root: Measurable,
  match: (props: Props) => boolean,
  hostOnly = false,
): { props: Props; fiber: Fiber } {
  for (const found of fibersBelow(root))
    if (match(found.props) && (!hostOnly || found.fiber.stateNode?.canonical)) return found;
  throw new Error('no matching element below the root view');
}

// Props of every native view below `root` that matches, e.g. every text.
export function hostPropsBelow(root: Measurable, match: (props: Props) => boolean): Props[] {
  const out: Props[] = [];
  for (const { props, fiber } of fibersBelow(root))
    if (fiber.stateNode?.canonical && match(props)) out.push(props);
  return out;
}

export function propsBelow(root: Measurable, match: (props: Props) => boolean): Props {
  return fiberBelow(root, match).props;
}

// The native view of the first host element below `root` whose props match, to measure it.
export function viewBelow(root: Measurable, match: (props: Props) => boolean): Measurable {
  const view = fiberBelow(root, match, true).fiber.stateNode?.canonical?.publicInstance;
  if (!view) throw new Error('matching element is not a host view');
  return view;
}

export const byLabel = (label: string, handler: string) => (props: Props) =>
  props.accessibilityLabel === label && typeof props[handler] === 'function';

export function press(root: Measurable, label: string) {
  (propsBelow(root, byLabel(label, 'onPress')).onPress as () => void)();
}

export function accessibilityAction(root: Measurable, label: string, actionName: string) {
  const props = propsBelow(root, byLabel(label, 'onAccessibilityAction'));
  (props.onAccessibilityAction as (e: { nativeEvent: { actionName: string } }) => void)({
    nativeEvent: { actionName },
  });
}
