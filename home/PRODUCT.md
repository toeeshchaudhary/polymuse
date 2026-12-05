# Polymuse website

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

The public website is a standalone Next.js App Router application in `home/`, written in TypeScript and React. Its pages serve desktop and mobile browsers.

## Users

Developers evaluating Polymuse want to see how their functions can work together across runtimes. Analysts and operations users need to see how to follow an existing workflow and interpret the output. A visitor installing the desktop app needs a short path from download to first successful run.

## Product Purpose

Help visitors understand the desktop IDE, try a representative calculation and decide whether to install it. A visitor should be able to explain what a node does, inspect the sample result and find the setup requirements for their language.

## Positioning

Polymuse turns a module’s exposed functions into nodes through Graftcode Gateway. The website demonstrates that mechanism with code, a graph and its results. The shared [product record](../PRODUCT.md) covers the desktop product.

## Operating Context

- The homepage introduces the product and links to the Windows installer.
- The workspace tour shows the actual canvas, source editor and Gateway manager.
- The transaction example lets visitors vary a threshold and see how the outlier count affects the score.
- The setup guide covers the first project, local Gateways and prerequisites for each of the seven supported languages. Each destination has a shareable URL.

## Capabilities and Constraints

The interactive scoring preview computes in the browser. Desktop execution requires the relevant local toolchain and Gateway. Release claims and download links should reflect available builds.

## Brand Commitments

Carry the desktop app’s diamond mark, charcoal surfaces, system typography and blue action color into a polished corporate website. Use the space of a multi-page site to show technical detail. Motion should help visitors follow execution, compare results or navigate.

## Evidence on Hand

Use the workspace captures in `public/product/` and the transaction graph in `../examples/transaction-analysis.json`. The default sample has twelve amounts. At two standard deviations it flags the 15,000 payment and produces a score of 8.3 out of 100.

## Product Principles

1. Explain the workflow through a specific input, function and observed result.
2. Give visitors a direct route to the depth they need, from a quick tour to runtime prerequisites.
3. Identify browser demonstrations and desktop captures so visitors know what they can interact with.
4. Ground product claims in the shipped app and its sample projects.

## Accessibility & Inclusion

Support keyboard navigation, visible focus and readable contrast. Pair color with text when reporting outcomes. Honor reduced-motion preferences and keep the complete result readable without animation.
