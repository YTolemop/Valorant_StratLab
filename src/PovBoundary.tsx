import { Component, type ReactNode } from "react";
export default class PovBoundary extends Component<
  { children: ReactNode; fallbackText: string },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <div className="boot">{this.props.fallbackText}</div>
    ) : (
      this.props.children
    );
  }
}
