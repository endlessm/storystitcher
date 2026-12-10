# SPDX-FileCopyrightText: The Threadbare Authors
# SPDX-License-Identifier: MPL-2.0
extends Area2D
## A StoryStitcher goal that does its work when the player walks into it: it can
## say something, bring in pieces that were waiting, and take pieces away.
## It works once.

@export var dialogue: DialogueResource
@export var show_pieces: Array[Node]
@export var hide_pieces: Array[Node]

var _rules: Node


func _ready() -> void:
	collision_layer = 0
	collision_mask = 1
	monitorable = false
	_rules = owner.get_node_or_null(^"StoryStitcher")
	if GameState.quest and GameState.quest.facts.get(_key(), false):
		return
	body_entered.connect(_on_body_entered)


func _on_body_entered(body: Node2D) -> void:
	if body is not Player:
		return
	body_entered.disconnect(_on_body_entered)
	if GameState.quest:
		GameState.quest.facts[_key()] = true
	for node: Node in show_pieces:
		if node and _rules:
			_rules.set_piece_visible(node, true)
	for node: Node in hide_pieces:
		if node and _rules:
			_rules.set_piece_visible(node, false)
	if dialogue:
		DialogueManager.show_dialogue_balloon(dialogue, "", [self, body])


func _key() -> String:
	return "%s:%s:fired" % [owner.scene_file_path, owner.get_path_to(self)]
