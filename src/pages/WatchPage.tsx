import { useParams } from "react-router-dom";
import { StateBlock } from "../components/StateBlock";

export function WatchPage() {
  const { episodeId } = useParams();
  return <StateBlock title="播放功能后续开放" detail={`第 ${episodeId ?? ""} 集播放页已预留`} />;
}
