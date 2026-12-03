# 現在の制限

この一覧は、動作済み機能と将来構想を混同しないためのものです。

## AI・文字起こし

- 外部接続を設定した環境ではGroq Whisper・Sonioxで文字起こし、Groq・OpenAIで整文や要約ができます。外部送信には各機能の設定と利用者の同意が必要です。Mockによる検証は、実サービスの精度・遅延・課金を保証しません。
- Sonioxは同じ会議内で話者を匿名ラベルに分けます。途中要約で発言を根拠とした名前候補が出る場合がありますが、本人を自動で特定する機能ではありません。確定操作をした名前だけを反映します。組織全体で辞書を管理する機能はありません。
- Local Whisperは対応する実行環境とモデルの準備が必要です。[Windows](SETUP_WINDOWS.md)と[macOS](SETUP_MACOS.md)では手順が異なります。
- PC性能、マイク、話し方、騒音により精度と遅延が変わります。過去の実機確認と残る評価項目は[OpenAI最終要約](OPENAI_FINAL_SUMMARY.md)を参照してください。

## データと共有

- 終了した会議の履歴は同じ端末・ブラウザー内に保存します。検索は保存済みの会議名・文字起こしが対象です。個別削除はできますが、クラウド同期、組織の保存期間・バックアップ・監査、過去の会議を横断するチャット検索には対応していません。
- 途中保存した会議は再読込後に確定済みの発話を復元します。未確定の音声や、マイク・外部処理が自動で再開されることを保証する機能ではありません。
- PDFに含めるのは最終要約のみで、文字起こし本文は含めません。端末の共有メニューにPDFを渡せる環境もありますが、クラウドの共有リンクを作る機能ではありません。[履歴・PDFの手順](HISTORY_ACTIONS.md)

## 利用者・配備

- 限定公開向けの合言葉認証はありますが、個別アカウント、組織単位の権限管理、管理者画面はありません。
- [Cloudflare Workers構成](../README.md#cloudflare-workers-へのデプロイ)と[Render + Supabaseの限定公開構成](LIMITED_PILOT.md)は利用上限の設定が異なります。配備設定が存在することは、実際の稼働・公開状態を示すものではありません。
- Local Whisperの同時セッション数や共有利用の条件は環境に依存します。組織の監視・災害復旧の運用は定義していません。

## UI・評価

- 実マイクの権限拒否やデバイス切替、長時間会議、断続的な再接続、大量発話、メモリ使用量は、利用する環境で追加評価が必要です。
- 狭い画面での操作、端末ごとのPDF保存と共有、支援技術での使いやすさは幅広い実機確認が必要です。

## 安全性の境界

- `.gitignore`と監査スクリプトは誤共有リスクを下げますが、秘密情報をすべて検出できるわけではありません。
- 保護トークン検証は保守的な文字列規則で、意味の正しさまでは判定できません。
- 法令や団体規則への準拠は保証しません。外部API、有料サービス、一般公開は事前の合意と、配備先ごとの設定・検証が必要です。

## Fun-ASR Phase 1a limitations

- The Fun-ASR code now includes a server-side WebSocket transport, but it is validated only with Fake Transport/Fake WebSocket tests. No live API connection or external audio transmission has occurred.
- The transport permits only a Singapore workspace-dedicated endpoint derived from a validated server-only Workspace ID and a fixed path. It does not use or fall back to the older `dashscope-intl.aliyuncs.com` domain, and it does not reconnect or replay audio automatically. Live behavior is still unverified.
- No API key, Workspace ID, account, Free Quota Only setting, or payment configuration has been created, configured, or used. The provider is not exposed in the user interface.
- Japanese recognition accuracy, latency, billing behavior, retention, and deletion remain unverified.
- Audio usage limits are in-memory integer counters. They do not survive a server restart and are not sufficient for production billing control.
- Before any live validation, institutional ownership, Free Quota Only, consent UI, retention terms, workspace/access-domain choice, and persistent usage enforcement require human approval. Local Whisper remains the fallback; Qwen3-ASR remains an unimplemented comparison candidate.
