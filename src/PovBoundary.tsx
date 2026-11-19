import { Component, type ReactNode } from "react";
export default class PovBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <div className="boot">
        此裝置無法開啟 3D，請使用上方「2D 戰術布置」繼續編輯。
      </div>
    ) : (
      this.props.children
    );
  }
}
