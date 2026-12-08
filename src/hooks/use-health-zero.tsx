import { useState, useEffect, useCallback } from 'react';
import { isLever } from '@/lib/node-status';
import { useUser } from './use-user';
import { useSkillTree } from './use-skill-tree';
import { getDecayHealthPenalty } from './use-skill-tree';
import { getNeglectBonusMultiplier } from '@/lib/daily-bonuses';

export function useHealthZero() {
  const { user, updateHealth } = useUser();
  const { nodes, resetCount, deleteNode, isNodeParked } = useSkillTree();

  const [showModal, setShowModal] = useState(false);
  const [hasTriggered, setHasTriggered] = useState(false);
  const [deletionsRequired, setDeletionsRequired] = useState(1);
  const [deletionsCompleted, setDeletionsCompleted] = useState(0);

  useEffect(() => {
    if (user.health <= 0 && !hasTriggered) {
      const healthBelowZero = Math.abs(user.health);
      const requiredDeletions = Math.max(1, Math.ceil(healthBelowZero / 100));
      setDeletionsRequired(requiredDeletions);
      setDeletionsCompleted(0);
      setShowModal(true);
      setHasTriggered(true);
    } else if (user.health > 0) {
      setHasTriggered(false);
      setDeletionsCompleted(0);
    }
  }, [user.health, hasTriggered]);

  const getAllActiveItems = useCallback(() => {
    const currentResetCount = resetCount ?? 0;

    const skillTreeNodes = Object.values(nodes).filter(
      node => (node.type === 'task' || node.type === 'routine' || node.type === 'habit') && !isLever(node) && !isNodeParked(node)
    );

    const nodesWithSeverity = skillTreeNodes.map(node => {
      let severityScore = 0;
      let resetsSince: number | null = null;

      if (node.type === 'task' || node.type === 'routine') {
        if (node.type === 'routine') {
          if (node.lastResetCount !== currentResetCount) {
            if (node.lastResetCount !== null && node.lastResetCount !== undefined) {
              resetsSince = Math.max(0, currentResetCount - node.lastResetCount);
            } else {
              resetsSince = Math.max(0, (node.resetsSinceLastCompletion || 0) + 1);
            }
          }
        } else {
          if (!node.checked) {
            if (node.lastResetCount !== null && node.lastResetCount !== undefined) {
              resetsSince = Math.max(0, currentResetCount - node.lastResetCount);
            } else {
              resetsSince = Math.max(0, (node.resetsSinceLastCompletion || 0) + 1);
            }
          }
        }
        severityScore = getDecayHealthPenalty(resetsSince);
      } else if (node.type === 'habit') {
        if (node.lastResetCount === currentResetCount || (node.checkedThisReset && node.lastResetCount === currentResetCount)) {
          resetsSince = null;
        } else if (node.lastResetCount !== null && node.lastResetCount !== undefined) {
          resetsSince = Math.max(0, currentResetCount - node.lastResetCount);
        } else {
          resetsSince = node.resetsSinceLastCompletion !== null && node.resetsSinceLastCompletion !== undefined
            ? Math.max(0, node.resetsSinceLastCompletion)
            : Math.max(0, currentResetCount);
        }
        severityScore = getNeglectBonusMultiplier(resetsSince) * 10;
      }

      return {
        type: node.type as 'task' | 'routine' | 'habit',
        id: node.id,
        title: node.label,
        severityScore,
        daysSince: resetsSince,
      };
    });

    nodesWithSeverity.sort((a, b) => b.severityScore - a.severityScore);

    return {
      all: nodesWithSeverity.map(({ severityScore, daysSince, ...rest }) => rest),
    };
  }, [nodes, resetCount, isNodeParked]);

  const deleteNodeFromSkillTree = useCallback((nodeId: string) => {
    deleteNode(nodeId);
  }, [deleteNode]);

  const deleteRandomItem = useCallback(() => {
    const { all } = getAllActiveItems();

    if (all.length === 0) {
      updateHealth(100 - user.health);
      setShowModal(false);
      return;
    }

    const randomIndex = Math.floor(Math.random() * all.length);
    const randomItem = all[randomIndex];

    deleteNodeFromSkillTree(randomItem.id);

    const newCompleted = deletionsCompleted + 1;
    setDeletionsCompleted(newCompleted);

    if (newCompleted >= deletionsRequired) {
      updateHealth(100 - user.health);
      setShowModal(false);
    }
  }, [getAllActiveItems, deleteNodeFromSkillTree, updateHealth, user.health, deletionsCompleted, deletionsRequired]);

  const deleteSelectedItem = useCallback((itemId: string, _itemType: 'task' | 'routine' | 'habit') => {
    deleteNodeFromSkillTree(itemId);

    const newCompleted = deletionsCompleted + 1;
    setDeletionsCompleted(newCompleted);

    if (newCompleted >= deletionsRequired) {
      updateHealth(100 - user.health);
      setShowModal(false);
    }
  }, [deleteNodeFromSkillTree, updateHealth, user.health, deletionsCompleted, deletionsRequired]);

  const closeModal = useCallback(() => {
    setShowModal(false);
  }, []);

  const bugRecovery = useCallback(() => {
    updateHealth(100 - user.health);
    setShowModal(false);
    setHasTriggered(false);
    setDeletionsCompleted(0);
  }, [updateHealth, user.health]);

  return {
    showModal,
    getAllActiveItems,
    deleteRandomItem,
    deleteSelectedItem,
    closeModal,
    deletionsRequired,
    deletionsCompleted,
    bugRecovery,
  };
}
