import { StateBlock } from "../components/StateBlock";

export function ComingSoonPage({ kind }: { kind: "following" | "user" }) {
  if (kind === "following") {
    return <StateBlock title="追番功能即将开放" detail="登录系统完成后，你可以在这里查看和管理追番状态。" />;
  }
  return <StateBlock title="登录系统开发中" detail="注册、登录和记住我功能将在下一阶段接入。" />;
}
