# コードの構成と依存関係

JavaScript と TypeScript の静的な参照を調べました。「ファイルの分布」にあるディレクトリごとに配下のファイルをまとめ、同じ区分内の参照を除いています。ビルド設定やテストも含みます。

```stats
5件 | ディレクトリ
161 / 161 | 解析したファイル
7組 | ディレクトリ間の参照
```

## どこから読み込んでいるか

| 参照元 | 参照先 | 参照元ファイル数 |
| --- | --- | --- |
| packages/viewer | packages/schema | 32 |
| scripts | packages/schema | 14 |
| packages/cli | packages/schema | 8 |
| scripts | packages/viewer | 5 |
| scripts | packages/cli | 4 |
| evals | packages/schema | 1 |
| packages/viewer | packages/cli | 1 |

## ファイルの分布

| ディレクトリ | ファイル数 |
| --- | --- |
| packages/viewer | 103 |
| scripts | 28 |
| packages/cli | 15 |
| packages/schema | 12 |
| evals | 3 |

## 調べた範囲

相対パスとリポジトリ内のパッケージ名で特定できた import を集計しました。型だけの参照、独自の別名、動的に決まる呼び出し、HTTP 通信は網羅していません。1 MiB を超えるファイルや構文を読み取れないファイルは件数にのみ含めます。

## ファイル別の参照先

矢印は参照先のディレクトリを示します。

```tree
evals/
  cases/
    02-waitlist-feature/
      context/
        routes-excerpt.ts
    04-billing-module-split/
      context/
        class-excerpts.ts
  collect.ts  → packages/schema
packages/
  cli/
    bin/
      devview.js
    src/
      delivery.ts  → packages/schema
      documents.ts  → packages/schema
      embed-images.ts  → packages/schema
      highlight.ts
      html.ts
      icons.ts  → packages/schema
      image.ts
      index.ts  → packages/schema
      library.ts
      link-icons.ts  → packages/schema
      outline.ts  → packages/schema
      server.ts
      viewer.ts
      watch.ts  → packages/schema
  schema/
    src/
      basics.ts
      calc.ts
      conclusion.ts
      diagrams.ts
      figures.ts
      index.ts
      lanes.ts
      math.ts
      proseFigures.ts
      reference.ts
      schemaIssues.ts
      viewer.ts
  viewer/
    src/
      App.tsx
      components.test.tsx  → packages/schema
      components/
        CaptureButtons.tsx
        CaptureStage.tsx
        CodeFence.tsx  → packages/schema
        CommandPalette.tsx  → packages/schema
        CopyMenu.tsx
        DocImage.tsx
        Expand.tsx
        FlowSteps.tsx  → packages/schema
        ImageNotes.tsx
        LinkPeek.tsx
        Markdown.tsx  → packages/schema
        PartTools.tsx
        PickMenu.tsx
        SaveMenu.tsx
        SectionMenu.tsx
        Shell.tsx
        ViewModal.tsx  → packages/schema
        ZoomPane.tsx
        parts.tsx  → packages/schema
        ui/
          badge.tsx
          button-group.tsx
          button.tsx
          card.tsx
          command.tsx
          context-menu.tsx
          dialog.tsx
          dropdown-menu.tsx
          hover-card.tsx
          kbd.tsx
          popover.tsx
          scroll-area.tsx
          table.tsx
          tooltip.tsx
      doc/
        Api.tsx  → packages/schema
        ArchCanvas.tsx  → packages/schema
        Blocks.tsx  → packages/schema
        BoxDiagrams.tsx
        Charts.tsx  → packages/schema
        Data.tsx  → packages/schema
        Doc.tsx  → packages/schema
        Er.tsx  → packages/schema
        Flow.tsx
        Gantt.tsx  → packages/schema
        GitGraph.tsx  → packages/schema
        Impacts.tsx
        Journey.tsx
        LaneAttach.tsx
        Review.tsx  → packages/schema
        States.tsx  → packages/schema
        Timeline.tsx  → packages/schema
        figures/
          Calc.tsx  → packages/schema
          MathBlock.tsx
          Pie.tsx  → packages/schema
          Sankey.tsx  → packages/schema
          common.tsx
          index.tsx
        laneKit.ts
      guide/
        Gallery.tsx
        GuidePages.tsx
        GuideSite.tsx
        examples.ts  → packages/schema
        links.ts
      lib/
        archLayout.ts
        boxGraph.ts
        capture-api.ts
        capture.ts
        clipboard.ts
        cloudIcons.ts  → packages/schema
        copy.ts  → packages/schema
        doc.ts  → packages/schema
        docPlan.ts  → packages/schema
        fit.ts
        flowPlayback.ts  → packages/schema
        geom.ts
        highlight.ts
        hubs.ts  → packages/schema
        keepCenter.ts
        land.ts
        layering.ts
        layers.ts
        linkIcons.ts
        load.ts  → packages/schema
        measure.ts
        model.ts  → packages/schema
        nav.ts
        original.ts
        overlay.ts
        pages.ts  → packages/schema
        path.ts
        place.ts
        refIndex.ts
        select.ts
        storage.ts
        store.tsx
        tableWidths.ts
        useDocuments.ts
        utils.ts
        wire.ts
        zip.ts
      main.tsx
    vite.config.ts  → packages/cli
scripts/
  browser.d.ts
  bundle.ts
  catalog-doc.ts  → packages/schema
  catalog.ts  → packages/cli, packages/schema
  chrome.ts  → packages/cli
  daily.ts
  doc-plan.test.ts  → packages/schema, packages/viewer
  document.test.ts
  flow.test.ts  → packages/viewer
  guide.ts
  highlight.test.ts  → packages/cli
  layout.test.ts  → packages/schema, packages/viewer
  no-clip.ts
  parallel.ts
  release.ts
  skill-reference.ts  → packages/schema
  smoke-calc.ts  → packages/schema
  smoke-conclusion.ts  → packages/schema
  smoke-data.ts
  smoke-figures.ts  → packages/schema
  smoke-inline-flow.ts  → packages/schema
  smoke-link-icons.ts  → packages/cli, packages/schema
  smoke-pages.ts  → packages/schema, packages/viewer
  smoke-prose.ts  → packages/schema
  smoke-save.ts  → packages/schema
  smoke.ts  → packages/schema, packages/viewer
  verify.test.ts
  verify.ts
```

集計対象は Git の `29138cd54fd7` です。
