import type { H5PExtrasWithState, H5PLibrary, XAPIEvent, XAPIVerb } from 'h5p-types';
import { H5P, H5PContentType } from 'h5p-utils';
import React, { useEffect, useRef, useState, type FC } from 'react';
import { useContentId, useH5PInstance } from 'use-h5p';
import { AriaLiveContext } from '../../contexts/AriaLiveContext';
import { useTranslation } from '../../hooks/useTranslation/useTranslation';
import {
  AnswerModeType,
  LanguageModeType,
  type InstanceConnector,
  type Params,
  type State,
  type SubContentType,
} from '../../types/types';
import { bubbleUp, bubbleDown, findLibraryInfo, libraryToString, sanitizeRecord } from '../../utils/h5p.utils';
import { blanksDefaultTranslations, dragTextDefaultTranslations } from '../../constants/defaultTranslations';
import { isNil } from '../../utils/type.utils';
import { parseSourceAndTarget, pickWords } from '../../utils/word.utils';
import { AriaLive } from '../AriaLive/AriaLive';
import { ScorePage } from '../ScorePage/ScorePage';
import { StatusBar } from '../StatusBar/StatusBar';
import { Toolbar } from '../Toolbar/Toolbar';
import './VocabularyDrill.scss';

type VocabularyDrillProps = {
  title: string;
  params: Params;
  words: string[];
  previousState: State | undefined;
  onChangeContentType: (
    type: AnswerModeType,
    contentType: SubContentType,
  ) => void;
  onChangeLanguageMode: (languageMode: LanguageModeType) => void;
  onTrigger: (event: XAPIVerb) => void;
  onPageChange: (page: number) => void;
  onCompletedPagesChange: (pages: number[]) => void;
  onInitalized: (params: InstanceConnector) => void;
  onResetTask: () => void;
  getCurrentState: () => State | undefined;
};

function attachContentType(
  contentId: string,
  extras: H5PExtrasWithState<unknown>,
  libraryInfo: Pick<
    H5PLibrary,
    'machineName' | 'majorVersion' | 'minorVersion'
  >,
  wrapper: HTMLElement,
  contentTypeParams: Record<string, unknown>,
  h5pMainInstance: H5PContentType
): SubContentType {
  const activeContentType = H5P.newRunnable(
    {
      library: libraryToString(libraryInfo),
      params: contentTypeParams,
    },
    contentId,
    H5P.jQuery(wrapper),
    undefined,
    extras,
  ) as unknown as SubContentType;

  // Forward resize events from main instance to subcontent instance and v. v.
  if (activeContentType) {
    bubbleUp(activeContentType, 'resize', h5pMainInstance);
    bubbleDown(h5pMainInstance, 'resize', [activeContentType]);
  }

  return activeContentType;
}

function createDragText(
  params: Params,
  contentId: string,
  words: string[],
  showTips: boolean,
  languageMode: LanguageModeType,
  extras: H5PExtrasWithState<unknown>,
  libraryInfo: Pick<
    H5PLibrary,
    'machineName' | 'majorVersion' | 'minorVersion'
  >,
  wrapper: HTMLElement,
  h5pMainInstance: H5PContentType
): SubContentType {
  const dragTextWords = parseSourceAndTarget(words, showTips, AnswerModeType.DragText, languageMode);

  const dragTextParams = {
    taskDescription: params.description ?? '',
    textField: dragTextWords,
    behaviour: {
      instantFeedback: params.behaviour.autoCheck,
      ...params.behaviour,
    },
    overallFeedback: params.overallFeedback,
    ...sanitizeRecord({ ...dragTextDefaultTranslations, ...params.dragtextl10n }),
  };

  const activeContentType = attachContentType(
    contentId,
    extras,
    libraryInfo,
    wrapper,
    dragTextParams,
    h5pMainInstance
  );

  return activeContentType;
}

function createFillIn(
  params: Params,
  contentId: string,
  words: string[],
  showTips: boolean,
  languageMode: LanguageModeType,
  extras: H5PExtrasWithState<unknown>,
  libraryInfo: Pick<
    H5PLibrary,
    'machineName' | 'majorVersion' | 'minorVersion'
  >,
  wrapper: HTMLElement,
  h5pMainInstance: H5PContentType
) {
  const { sourceLanguage, targetLanguage } = params;
  const fillInWords = parseSourceAndTarget(
    words,
    showTips,
    AnswerModeType.FillIn,
    languageMode,
    sourceLanguage,
    targetLanguage
  );

  const fillInParams = {
    text: params.description ?? '',
    questions: [fillInWords],
    behaviour: params.behaviour,
    overallFeedback: params.overallFeedback,
    ...sanitizeRecord({ ...blanksDefaultTranslations, ...params.blanksl10n }),
  };

  return attachContentType(
    contentId,
    extras,
    libraryInfo,
    wrapper,
    fillInParams,
    h5pMainInstance
  );
}

export const VocabularyDrill: FC<VocabularyDrillProps> = ({
  title,
  params,
  words,
  previousState,
  onChangeContentType,
  onChangeLanguageMode,
  onTrigger,
  onPageChange,
  onCompletedPagesChange,
  onInitalized,
  onResetTask,
  getCurrentState,
}) => {
  const { behaviour, sourceLanguage, targetLanguage, overallFeedback } = params;

  const {
    answerMode,
    enableSwitchAnswerModeButton,
    enableSwitchWordsButton,
    enableSolutionsButton,
    enableRetry,
    showTips,
  } = behaviour;

  const initialAnswerMode =
    previousState?.activeAnswerMode ?? (answerMode as AnswerModeType);
  const initialLanguageMode =
    previousState?.activeLanguageMode ?? LanguageModeType.Target;

  const { t } = useTranslation();
  const contentId = useContentId();
  const h5pMainInstance = useH5PInstance();

  const wrapperRef = useRef<HTMLDivElement>(null);

  const [activeAnswerMode, setActiveAnswerMode] = useState(initialAnswerMode);
  const [activeLanguageMode, setActiveLanguageMode] =
    useState(initialLanguageMode);
  const [hasWords, setHasWords] = useState(true);
  const [page, setPage] = useState(previousState?.page ?? 0);
  const [score, setScore] = useState(previousState?.score ?? 0);
  const [ariaLiveText, setAriaLiveText] = useState('');
  const [showResults, setShowResults] = useState(false);
  const [completedPages, setCompletedPages] = useState<Set<number>>(
    new Set(
      previousState?.completedPages ??
      Array.from({ length: previousState?.page ?? 0 }, (_, index) => index)
    )
  );
  const [disableNextButton, setDisableNextButton] =
    useState(!completedPages.has(page));
  const [disableTools, setDisableTools] = useState(completedPages.has(page));

  useEffect(() => {
    onCompletedPagesChange([...completedPages]);
  }, [completedPages]);

  const activeContentType = useRef<SubContentType | undefined>(undefined);
  // Per-item answers, diffed on 'interacted' since neither content type's event identifies the changed item.
  const interactionSnapshot = useRef<Array<string | null>>([]);
  const lastInteractionCorrect = useRef<boolean | null>(null);
  const pageMaxScores = useRef<Record<number, number>>({});

  const totalNumberOfWords = words.length;

  const numberOfWordsToShow =
    behaviour.numberOfWordsToShow &&
      behaviour.numberOfWordsToShow > 0 &&
      behaviour.numberOfWordsToShow <= totalNumberOfWords
      ? behaviour.numberOfWordsToShow
      : totalNumberOfWords;

  const totalPages = Math.ceil(totalNumberOfWords / numberOfWordsToShow) + 1; // add 1 for score page
  const multiplePages = (totalPages - 1) > 1; // subtract 1 for score page
  const showNextButton = (page + 1) * numberOfWordsToShow < totalNumberOfWords;

  const pickedWords = pickWords(
    words,
    multiplePages ? page : 0,
    numberOfWordsToShow
  );

  const totalContentPages = totalPages - 1; // subtract 1 for score page

  // Skip initial mount so resuming into already-completed exercise doesn't re-trigger 'completed'.
  const hasMounted = useRef(false);
  useEffect(() => {
    if (!hasMounted.current) {
      hasMounted.current = true;
      return;
    }

    if (completedPages.size === totalContentPages) {
      // Give the subcontent's own statement time to be triggered first
      window.requestAnimationFrame(() => {
        onTrigger('completed');
      });
    }
  }, [completedPages, totalContentPages]);

  const dragTextLibraryInfo = findLibraryInfo('H5P.DragText');
  const fillInTheBlanksLibraryInfo = findLibraryInfo('H5P.Blanks');

  if (isNil(dragTextLibraryInfo)) {
    throw new Error(
      'H5P.VocabularyDrill: H5P.DragText is missing in the list of preloaded dependencies',
    );
  }

  if (isNil(fillInTheBlanksLibraryInfo)) {
    throw new Error(
      'H5P.VocabularyDrill: H5P.Blanks is missing in the list of preloaded dependencies',
    );
  }

  const handleAnswerModeChange = (): void => {
    const newAnswerMode =
      activeAnswerMode === AnswerModeType.DragText
        ? AnswerModeType.FillIn
        : AnswerModeType.DragText;

    setActiveAnswerMode(newAnswerMode);
  };

  const handleLanguageModeChange = (): void => {
    const newLanguageMode =
      activeLanguageMode === LanguageModeType.Target
        ? LanguageModeType.Source
        : LanguageModeType.Target;

    setActiveLanguageMode(newLanguageMode);
    onChangeLanguageMode(newLanguageMode);
  };

  const handleShowResults = () => {
    const newPage = page + 1;

    setShowResults(true);
    setPage(newPage);
  };

  const handleAnswered = () => {
    setDisableTools(true);
    setDisableNextButton(false);

    const newScore = score + (activeContentType.current?.getScore() ?? 0);
    setScore(newScore);
    setCompletedPages((previous) => new Set(previous).add(page));
  };

  const handleInteracted = (): void => {
    onTrigger('interacted');
  };

  /**
   * Get snapshot of every droppable's/cloze's current answer, to diff and detect which one changed.
   * @returns {Array<string | null>} Current answer per item, `null` for an empty DragText droppable.
   */
  const getInteractionSnapshot = (): Array<string | null> => {
    if (activeAnswerMode === AnswerModeType.FillIn) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const clozes = (activeContentType.current as any)?.clozes ?? [];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return clozes.map((cloze: any) => cloze.getUserAnswer());
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const droppables = (activeContentType.current as any)?.droppables ?? [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return droppables.map((droppable: any) => droppable.containedDraggable?.getAnswerText() ?? null);
  };

  const handleRetry = (): void => {
    setDisableTools(false);
    setDisableNextButton(true);

    setScore(score - (activeContentType.current?.getScore() ?? 0));

    setCompletedPages((previous) => {
      const next = new Set(previous);
      next.delete(page);
      return next;
    });

    interactionSnapshot.current = getInteractionSnapshot();
    lastInteractionCorrect.current = null;
  };

  const handleShowSolution = (): void => {
    const wrapper = wrapperRef.current;
    if (!wrapper) {
      return;
    }

    const target = activeLanguageMode === LanguageModeType.Target;

    if (activeAnswerMode === AnswerModeType.FillIn) {
      wrapper.querySelectorAll('.h5p-question-content .h5p-correct-answer').forEach((element) => {
        element.setAttribute('lang', target ? targetLanguage : sourceLanguage);
        // If we want the solution to be read out loud, we need to remove the aria-hidden attribute
        element.removeAttribute('aria-hidden');
      });
    }
    else {
      wrapper.querySelectorAll('.h5p-question-content .h5p-drag-show-solution-container').forEach((element) => {
        if (element.lastChild) {
          const span = document.createElement('span');
          span.className = 'h5p-vocabulary-drill-solution-text';
          span.textContent = element.lastChild.textContent;
          span.setAttribute('lang', target ? targetLanguage : sourceLanguage);
          element.replaceChild(span, element.lastChild);
        }
      });
    }
  };

  /**
   * Set language attribute of draggable elements based on active language mode.
   */
  const setDraggableLanguageAttribute = (): void => {
    const wrapper = wrapperRef.current;
    if (!wrapper) {
      return;
    }
    if (activeAnswerMode !== AnswerModeType.DragText) {
      return;
    }

    const target = activeLanguageMode === LanguageModeType.Target;

    wrapper.querySelectorAll('.h5p-drag-droppable-words .ui-draggable').forEach((element) => {
      element?.setAttribute('lang', target ? targetLanguage : sourceLanguage);
    });
  };

  /**
   * Check whether specific droppable (DragText) or cloze (FillIn) currently holds correct answer.
   * @param {number} index Index of item to check within its content type's own collection.
   * @returns {boolean} True if item at given index is correct.
   */
  const isInteractionCorrect = (index: number): boolean => {
    if (activeAnswerMode === AnswerModeType.FillIn) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return !!(activeContentType.current as any)?.clozes?.[index]?.correct();
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return !!(activeContentType.current as any)?.droppables?.[index]?.isCorrect();
  };

  const hasNoInnerText = (element: Element | null): boolean => {
    if (!element) {
      return true;
    }

    return Array.from(element.childNodes).every((node) => {
      if (
        node.nodeType === Node.TEXT_NODE &&
        node.textContent && node.textContent.trim() !== ''
      ) {
        return false;
      }

      else if (
        node.nodeType === Node.ELEMENT_NODE &&
        !hasNoInnerText(node as HTMLElement)
      ) {
        return false;
      }

      return true;
    });
  };

  const createRunnable = () => {
    const wrapper = wrapperRef.current;

    if (!wrapper) {
      return;
    }

    const addRunnable = () => {
      if (pickedWords.length === 0) {
        setHasWords(false);
        return;
      }

      const extras = {
        previousState: getCurrentState()?.[activeAnswerMode],
      } as H5PExtrasWithState<unknown>;

      switch (activeAnswerMode) {
        case AnswerModeType.DragText: {
          activeContentType.current = createDragText(
            params,
            contentId,
            pickedWords,
            showTips,
            activeLanguageMode,
            extras,
            dragTextLibraryInfo,
            wrapper,
            h5pMainInstance
          );
          break;
        }

        case AnswerModeType.FillIn: {
          activeContentType.current = createFillIn(
            params,
            contentId,
            pickedWords,
            showTips,
            activeLanguageMode,
            extras,
            fillInTheBlanksLibraryInfo,
            wrapper,
            h5pMainInstance
          );
          break;
        }

        default: {
          throw new Error(
            `H5P.VocabularyDrill: Invalid answer mode '${activeAnswerMode}'`,
          );
        }
      }

      const introductionDOM = wrapper.querySelector('.h5p-question-introduction');
      if (introductionDOM) {
        introductionDOM.classList.toggle(
          'display-none',
          hasNoInnerText(introductionDOM)
        );
      }

      // Remove previous state once used to start with clean slate after resets
      previousState = undefined;

      interactionSnapshot.current = getInteractionSnapshot();
      lastInteractionCorrect.current = null;
      pageMaxScores.current[page] = activeContentType.current.getMaxScore();

      activeContentType.current.on('xAPI', (event: XAPIEvent) => {
        if (event.getVerb() === 'answered') {
          handleAnswered();

          if (enableRetry) {
            // Wait for the retry button to be added to the DOM
            requestAnimationFrame(() => {
              requestAnimationFrame(() => {
                // The retry button is not always added to the DOM at this point when DragText
                // is used, so we need to wait for the next animation frame to be sure
                requestAnimationFrame(() => {
                  const retryButton =
                    wrapper.querySelector('button.h5p-theme-button.h5p-theme-retry') ??
                    wrapper.querySelector('button.h5p-question-try-again');
                  retryButton?.addEventListener('click', handleRetry, { once: true });
                });
              });
            });
          }

          if (enableSolutionsButton) {
            // Wait for the show solution button to be added to the DOM
            requestAnimationFrame(() => {
              requestAnimationFrame(() => {
                // The show solution button is not always added to the DOM at this point when DragText
                // is used, so we need to wait for the next animation frame to be sure
                requestAnimationFrame(() => {
                  const showSolutionButton = wrapper.querySelector('button.h5p-question-show-solution');
                  showSolutionButton?.addEventListener('click', handleShowSolution, { once: true });
                });
              });
            });
          }

        }
        else if (event.getVerb() === 'interacted') {
          if (params.behaviour.autoCheck) {
            const currentSnapshot = getInteractionSnapshot();
            const changedIndices = currentSnapshot
              .map((answer, index) => ({ answer, index }))
              .filter(({ answer, index }) => answer !== interactionSnapshot.current[index]);
            interactionSnapshot.current = currentSnapshot;

            const interacted = changedIndices.find(({ answer }) => answer !== null) ?? changedIndices[0];
            if (interacted) {
              lastInteractionCorrect.current = isInteractionCorrect(interacted.index);
            }
          }

          if (activeAnswerMode === AnswerModeType.DragText) {
            // Wait for the draggable element to be added to the DOM before setting the lang attribute
            requestAnimationFrame(() => {
              setDraggableLanguageAttribute();
            });
          }

          handleInteracted();
        }
      });

      onChangeContentType(activeAnswerMode, activeContentType.current);
    };

    const removeRunnable = (): void => {
      if (wrapper) {
        wrapper.replaceChildren();
        wrapper.className = '';
      }
    };

    // Remove previous resize listener
    activeContentType.current?.off('resize');

    // Remove previous xAPIEvent listener
    activeContentType.current?.off('xAPI');

    removeRunnable();
    addRunnable();
  };

  // Fighting against React.StrictMode to not re-create runnable on remount
  let shouldCreateRunnable = true;
  useEffect(() => {
    if (!shouldCreateRunnable) {
      return;
    }
    if (showResults) {
      return;
    }

    shouldCreateRunnable = false;
    createRunnable();
  }, [activeAnswerMode, activeLanguageMode, page]);

  const handleNext = () => {
    const newPage = page + 1;
    previousState = undefined;

    setPage(newPage);
    onPageChange(newPage);

    setDisableNextButton(true);
    setDisableTools(false);

    // Make sure the first element on the new page is focused
    if (activeAnswerMode === AnswerModeType.DragText) {
      // TODO: Why was this not properly typed to begin with?
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (activeContentType.current as any).$introduction.parent().focus();
    }
    else if (activeAnswerMode === AnswerModeType.FillIn) {
      // TODO: Why was this not properly typed to begin with?
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (activeContentType.current as any).a11yHeader.focus();
    }
  };

  const handleRestart = () => {
    previousState = undefined;
    activeContentType.current?.resetTask();
    setShowResults(false);
    setPage(0);
    setScore(0);
    setDisableNextButton(true);
    setDisableTools(false);
    setCompletedPages(new Set());

    // Don't rely solely on addRunnable: unchanged page 0 won't rerun effect, recreate content type.
    interactionSnapshot.current = getInteractionSnapshot();
    lastInteractionCorrect.current = null;
  };

  const getLastInteractionCorrect = (): boolean | null => lastInteractionCorrect.current;

  const getMaxScore = (): number => {
    let total = 0;

    for (let contentPage = 0; contentPage < totalContentPages; contentPage++) {
      total += pageMaxScores.current[contentPage] ??
        pickWords(words, contentPage, numberOfWordsToShow).length;
    }

    return total;
  };

  onInitalized({
    resetInstance: handleRestart,
    getScoreInstance: () => score,
    getMaxScoreInstance: getMaxScore,
    wasLastInteractionCorrectAnswer: getLastInteractionCorrect,
  });

  /**
   * Adds lang attributes to the source and target words.
   */
  const overrideAttributes = () => {
    const wrapper = wrapperRef.current;
    if (!wrapper) {
      return;
    }

    const target = activeLanguageMode === LanguageModeType.Target;

    // Add lang attributes to Blanks
    if (activeAnswerMode === AnswerModeType.FillIn) {
      wrapper.querySelectorAll('.h5p-question-content input').forEach((element) => {
        element.setAttribute('lang', target ? targetLanguage : sourceLanguage);
      });
    }
    else {
      wrapper.querySelectorAll('.h5p-drag-droppable-words .ui-droppable')
        .forEach((element, index) => {
          const sourceWord = pickedWords[index].split(',')[target ? 0 : 1].split('/')[0];

          const ariaLabelAmendmend = t('dragTextDropzoneAria')
            .replace(/@sourceWord/g, sourceWord);

          const ariaLabel = [
            element.getAttribute('aria-label'),
            ariaLabelAmendmend
          ].filter((part) => part && part !== '').join(' ');

          element.setAttribute('aria-label', ariaLabel);
        });

      // Add lang attributes to DragText
      wrapper.querySelectorAll('.h5p-drag-droppable-words span').forEach((element) => {
        element.setAttribute('lang', target ? sourceLanguage : targetLanguage);
      });

      wrapper.querySelectorAll('.h5p-drag-draggables-container .ui-draggable').forEach((element) => {
        // Only add lang attribute to the first <span>, otherwise the a11y descriptive text
        // on the second <span> might get the wrong language.
        (element.firstChild as HTMLSpanElement).setAttribute('lang', target ? targetLanguage : sourceLanguage);
      });
    }
  };

  /**
   * Adds grid titles to the top of the grid.
   */
  const addGridTitles = () => {
    const wrapper = wrapperRef.current;
    if (!wrapper) {
      return;
    }

    if (wrapper.querySelector('.h5p-vocabulary-drill-grid-title')) {
      return;
    }

    const targetLabel = params.targetLanguageName ?? null;
    const sourceLabel = params.sourceLanguageName ?? null;

    const target = activeLanguageMode === LanguageModeType.Target;

    const targetTitleElement = document.createElement('div');
    targetTitleElement.className = 'h5p-vocabulary-drill-grid-title';
    targetTitleElement.textContent = target ? targetLabel : sourceLabel;

    const sourceTitleElement = document.createElement('div');
    sourceTitleElement.className = 'h5p-vocabulary-drill-grid-title';
    sourceTitleElement.textContent = target ? sourceLabel : targetLabel;

    const gridContainer: HTMLElement | null = activeAnswerMode === AnswerModeType.FillIn ?
      wrapper.querySelector('.h5p-question-content p') :
      wrapper.querySelector('.h5p-drag-droppable-words');

    if (gridContainer) {
      gridContainer.prepend(targetTitleElement);
      gridContainer.prepend(sourceTitleElement);
    }
  };

  const overrideDraggableHandling = () => {
    const wrapper = wrapperRef.current;
    if (!wrapper) {
      return;
    }

    if (activeContentType.current?.libraryInfo?.machineName !== 'H5P.DragText') {
      return;
    }

    const instance = activeContentType.current;

    /*
     * Ignoring TypeScript errors here for not having to go down the rabbit hole
     * of extending the type definitions for content types (which would change)
     * frequently and of also having to extend the type definitions for jQuery
     * regarding jQueryUI.
     */
    wrapper.querySelectorAll('.h5p-drag-droppable-words .ui-droppable')
      .forEach((element) => {
        // @ts-expect-error No jQueryUI types available
        H5P.jQuery(element).droppable({
          tolerance: 'touch',
          over: (event: Event) => {
            // @ts-expect-error No jQueryUI types available
            instance.droppables?.forEach((droppable) => {
              if (droppable.getElement() !== event.target) {
                droppable.$dropzone.droppable({ disabled: true });
              }
            });
          },
          out: () => {
            // @ts-expect-error No jQueryUI types available
            instance.droppables?.forEach((droppable) => {
              droppable.$dropzone.droppable({ disabled: false });
            });
          }
        });

        H5P.jQuery(element).on('drop', () => {
          // @ts-expect-error No jQueryUI types available
          instance.droppables?.forEach((droppable) => {
            droppable.$dropzone.droppable({ disabled: false });
          });
        });
      });
  };

  h5pMainInstance.trigger('resize');

  useEffect(() => {
    overrideAttributes();
    addGridTitles();
    // Obsolete once https://h5ptechnology.atlassian.net/browse/HFP-3847 is done and released
    overrideDraggableHandling();
  }, [activeLanguageMode, activeAnswerMode, wrapperRef, page]);

  return (
    <AriaLiveContext.Provider value={{ ariaLiveText, setAriaLiveText }}>
      {hasWords ? (
        <div className="h5p-vocabulary-drill-outer-wrapper">
          <Toolbar
            title={title}
            activeAnswerMode={activeAnswerMode}
            activeLanguageMode={activeLanguageMode}
            enableAnswerMode={enableSwitchAnswerModeButton}
            enableLanguageMode={enableSwitchWordsButton}
            onAnswerModeChange={handleAnswerModeChange}
            onLanguageModeChange={handleLanguageModeChange}
            sourceLanguageCode={sourceLanguage}
            targetLanguageCode={targetLanguage}
            disableTools={disableTools}
          />
          {!showResults && <div ref={wrapperRef} className="h5p-vocabulary-drill-content-wrapper" />}
          {showResults && (
            <ScorePage
              score={score}
              maxScore={words.length}
              overallFeedbacks={overallFeedback as object[]}
              onRestart={onResetTask}
            />
          )}
          {multiplePages && (
            <StatusBar
              page={page + 1}
              totalPages={totalPages}
              score={score}
              totalScore={totalNumberOfWords}
              showNextButton={showNextButton}
              disableNextButton={disableNextButton}
              onNext={handleNext}
              onShowResults={handleShowResults}
            />
          )}
        </div>
      ) : (
        <div className="h5p-vocabulary-drill-empty-state">{t('noValidWords')}</div>
      )}
      <AriaLive />
    </AriaLiveContext.Provider>
  );
};
