
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "admin_message_replies": {
                  Row: {
                    "author_id": string,"body": string,"created_at": string,"id": string,"is_admin_reply": boolean,"message_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id": string,"body": string,"created_at"?: string,"id"?: string,"is_admin_reply"?: boolean,"message_id": string
                  }
                  Update: {
                    "author_id"?: string,"body"?: string,"created_at"?: string,"id"?: string,"is_admin_reply"?: boolean,"message_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "admin_message_replies_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "admin_message_replies_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "v_public_profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "admin_message_replies_message_id_fkey"
      columns: ["message_id"]
isOneToOne: false
      referencedRelation: "admin_messages"
      referencedColumns: ["id"]
    }
                  ]
                },"admin_messages": {
                  Row: {
                    "assigned_admin_id": string | null,"body": string,"created_at": string,"id": string,"sender_id": string,"status": Database["public"]['Enums']["admin_message_status"],"subject": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_admin_id"?: string | null,"body": string,"created_at"?: string,"id"?: string,"sender_id": string,"status"?: Database["public"]['Enums']["admin_message_status"],"subject": string,"updated_at"?: string
                  }
                  Update: {
                    "assigned_admin_id"?: string | null,"body"?: string,"created_at"?: string,"id"?: string,"sender_id"?: string,"status"?: Database["public"]['Enums']["admin_message_status"],"subject"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "admin_messages_assigned_admin_id_fkey"
      columns: ["assigned_admin_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "admin_messages_assigned_admin_id_fkey"
      columns: ["assigned_admin_id"]
isOneToOne: false
      referencedRelation: "v_public_profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "admin_messages_sender_id_fkey"
      columns: ["sender_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "admin_messages_sender_id_fkey"
      columns: ["sender_id"]
isOneToOne: false
      referencedRelation: "v_public_profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"announcements": {
                  Row: {
                    "author_id": string,"body": string,"created_at": string,"deleted_at": string | null,"id": string,"pinned": boolean,"published_at": string | null,"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id": string,"body": string,"created_at"?: string,"deleted_at"?: string | null,"id"?: string,"pinned"?: boolean,"published_at"?: string | null,"title": string,"updated_at"?: string
                  }
                  Update: {
                    "author_id"?: string,"body"?: string,"created_at"?: string,"deleted_at"?: string | null,"id"?: string,"pinned"?: boolean,"published_at"?: string | null,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "announcements_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "announcements_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "v_public_profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"anonymous_feedback": {
                  Row: {
                    "body": string,"created_at": string,"id": string,"moderated_by": string | null,"moderation_reason": string | null,"status": Database["public"]['Enums']["feedback_status"],"submission_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"created_at"?: string,"id"?: string,"moderated_by"?: string | null,"moderation_reason"?: string | null,"status"?: Database["public"]['Enums']["feedback_status"],"submission_id": string,"updated_at"?: string
                  }
                  Update: {
                    "body"?: string,"created_at"?: string,"id"?: string,"moderated_by"?: string | null,"moderation_reason"?: string | null,"status"?: Database["public"]['Enums']["feedback_status"],"submission_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "anonymous_feedback_moderated_by_fkey"
      columns: ["moderated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "anonymous_feedback_moderated_by_fkey"
      columns: ["moderated_by"]
isOneToOne: false
      referencedRelation: "v_public_profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "anonymous_feedback_submission_id_fkey"
      columns: ["submission_id"]
isOneToOne: false
      referencedRelation: "submissions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "anonymous_feedback_submission_id_fkey"
      columns: ["submission_id"]
isOneToOne: false
      referencedRelation: "v_event_submissions"
      referencedColumns: ["id"]
    }
                  ]
                },"audit_logs": {
                  Row: {
                    "action": string,"actor_id": string | null,"actor_role": string,"event_id": string | null,"id": string,"metadata": NonNullable<Json>,"occurred_at": string,"reason": string | null,"target_id": string | null,"target_type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"actor_role": string,"event_id"?: string | null,"id"?: string,"metadata"?: NonNullable<Json>,"occurred_at"?: string,"reason"?: string | null,"target_id"?: string | null,"target_type": string
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"actor_role"?: string,"event_id"?: string | null,"id"?: string,"metadata"?: NonNullable<Json>,"occurred_at"?: string,"reason"?: string | null,"target_id"?: string | null,"target_type"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "audit_logs_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "audit_logs_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "v_public_profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "audit_logs_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    }
                  ]
                },"evaluation_criteria": {
                  Row: {
                    "created_at": string,"description": string,"event_id": string,"id": string,"max_points": number,"name": string,"sort_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description"?: string,"event_id": string,"id"?: string,"max_points": number,"name": string,"sort_order"?: number
                  }
                  Update: {
                    "created_at"?: string,"description"?: string,"event_id"?: string,"id"?: string,"max_points"?: number,"name"?: string,"sort_order"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "evaluation_criteria_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    }
                  ]
                },"evaluation_scores": {
                  Row: {
                    "criterion_id": string,"evaluation_id": string,"event_id": string,"score": number
                  }
                  ComputedFields: never
                  Insert: {
                    "criterion_id": string,"evaluation_id": string,"event_id": string,"score": number
                  }
                  Update: {
                    "criterion_id"?: string,"evaluation_id"?: string,"event_id"?: string,"score"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "evaluation_scores_event_id_criterion_id_fkey"
      columns: ["event_id","criterion_id"]
isOneToOne: false
      referencedRelation: "evaluation_criteria"
      referencedColumns: ["event_id","id"]
    },{
      foreignKeyName: "evaluation_scores_event_id_evaluation_id_fkey"
      columns: ["event_id","evaluation_id"]
isOneToOne: false
      referencedRelation: "evaluations"
      referencedColumns: ["event_id","id"]
    }
                  ]
                },"evaluations": {
                  Row: {
                    "comment": string,"created_at": string,"event_id": string,"id": string,"judge_id": string,"submission_id": string,"submitted_at": string | null,"total_score": number | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "comment"?: string,"created_at"?: string,"event_id": string,"id"?: string,"judge_id": string,"submission_id": string,"submitted_at"?: string | null,"total_score"?: number | null,"updated_at"?: string
                  }
                  Update: {
                    "comment"?: string,"created_at"?: string,"event_id"?: string,"id"?: string,"judge_id"?: string,"submission_id"?: string,"submitted_at"?: string | null,"total_score"?: number | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "evaluations_event_id_judge_id_fkey"
      columns: ["event_id","judge_id"]
isOneToOne: false
      referencedRelation: "event_judges"
      referencedColumns: ["event_id","judge_id"]
    },{
      foreignKeyName: "evaluations_event_id_submission_id_fkey"
      columns: ["event_id","submission_id"]
isOneToOne: false
      referencedRelation: "submissions"
      referencedColumns: ["event_id","id"]
    },{
      foreignKeyName: "evaluations_event_id_submission_id_fkey"
      columns: ["event_id","submission_id"]
isOneToOne: false
      referencedRelation: "v_event_submissions"
      referencedColumns: ["event_id","id"]
    }
                  ]
                },"event_judges": {
                  Row: {
                    "assigned_at": string,"assigned_by": string,"event_id": string,"judge_id": string,"remove_reason": string | null,"removed_at": string | null,"removed_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_at"?: string,"assigned_by": string,"event_id": string,"judge_id": string,"remove_reason"?: string | null,"removed_at"?: string | null,"removed_by"?: string | null
                  }
                  Update: {
                    "assigned_at"?: string,"assigned_by"?: string,"event_id"?: string,"judge_id"?: string,"remove_reason"?: string | null,"removed_at"?: string | null,"removed_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "event_judges_assigned_by_fkey"
      columns: ["assigned_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "event_judges_assigned_by_fkey"
      columns: ["assigned_by"]
isOneToOne: false
      referencedRelation: "v_public_profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "event_judges_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "event_judges_judge_id_fkey"
      columns: ["judge_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "event_judges_judge_id_fkey"
      columns: ["judge_id"]
isOneToOne: false
      referencedRelation: "v_public_profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "event_judges_removed_by_fkey"
      columns: ["removed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "event_judges_removed_by_fkey"
      columns: ["removed_by"]
isOneToOne: false
      referencedRelation: "v_public_profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"event_results": {
                  Row: {
                    "calculated_at": string,"calculated_by": string,"event_id": string,"final_score": number,"judge_average": number,"judge_contribution": number,"judge_eval_count": number,"rank": number,"reader_contribution": number,"reader_score": number,"reader_vote_count": number,"scoring_version": number,"submission_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "calculated_at"?: string,"calculated_by": string,"event_id": string,"final_score": number,"judge_average": number,"judge_contribution": number,"judge_eval_count": number,"rank": number,"reader_contribution": number,"reader_score": number,"reader_vote_count": number,"scoring_version": number,"submission_id": string
                  }
                  Update: {
                    "calculated_at"?: string,"calculated_by"?: string,"event_id"?: string,"final_score"?: number,"judge_average"?: number,"judge_contribution"?: number,"judge_eval_count"?: number,"rank"?: number,"reader_contribution"?: number,"reader_score"?: number,"reader_vote_count"?: number,"scoring_version"?: number,"submission_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "event_results_calculated_by_fkey"
      columns: ["calculated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "event_results_calculated_by_fkey"
      columns: ["calculated_by"]
isOneToOne: false
      referencedRelation: "v_public_profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "event_results_event_id_submission_id_fkey"
      columns: ["event_id","submission_id"]
isOneToOne: false
      referencedRelation: "submissions"
      referencedColumns: ["event_id","id"]
    },{
      foreignKeyName: "event_results_event_id_submission_id_fkey"
      columns: ["event_id","submission_id"]
isOneToOne: false
      referencedRelation: "v_event_submissions"
      referencedColumns: ["event_id","id"]
    }
                  ]
                },"event_scoring": {
                  Row: {
                    "allow_multiple_votes_same_entry": boolean,"count_deactivated_judge_evals": boolean,"count_deactivated_voter_votes": boolean,"event_id": string,"judge_weight": number,"reader_normalization": string,"reader_weight": number,"rubric_total_points": number,"tie_break_mode": Database["public"]['Enums']["tie_break_mode"],"updated_at": string,"votes_per_member": number
                  }
                  ComputedFields: never
                  Insert: {
                    "allow_multiple_votes_same_entry"?: boolean,"count_deactivated_judge_evals"?: boolean,"count_deactivated_voter_votes"?: boolean,"event_id": string,"judge_weight"?: number,"reader_normalization"?: string,"reader_weight"?: number,"rubric_total_points"?: number,"tie_break_mode"?: Database["public"]['Enums']["tie_break_mode"],"updated_at"?: string,"votes_per_member"?: number
                  }
                  Update: {
                    "allow_multiple_votes_same_entry"?: boolean,"count_deactivated_judge_evals"?: boolean,"count_deactivated_voter_votes"?: boolean,"event_id"?: string,"judge_weight"?: number,"reader_normalization"?: string,"reader_weight"?: number,"rubric_total_points"?: number,"tie_break_mode"?: Database["public"]['Enums']["tie_break_mode"],"updated_at"?: string,"votes_per_member"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "event_scoring_event_id_fkey"
      columns: ["event_id"]
isOneToOne: true
      referencedRelation: "events"
      referencedColumns: ["id"]
    }
                  ]
                },"event_tie_break_rules": {
                  Row: {
                    "criterion_id": string,"event_id": string,"priority_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "criterion_id": string,"event_id": string,"priority_order": number
                  }
                  Update: {
                    "criterion_id"?: string,"event_id"?: string,"priority_order"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "event_tie_break_rules_event_id_criterion_id_fkey"
      columns: ["event_id","criterion_id"]
isOneToOne: true
      referencedRelation: "evaluation_criteria"
      referencedColumns: ["event_id","id"]
    }
                  ]
                },"events": {
                  Row: {
                    "allow_author_self_feedback": boolean,"allow_judge_entry": boolean,"allow_judge_voting": boolean,"anon_feedback_visible_during_judging": boolean,"created_at": string,"created_by": string,"deadline_at": string | null,"description": string,"id": string,"judging_closes_at": string | null,"judging_opens_at": string | null,"max_pdf_bytes": number,"max_words": number | null,"members_can_read_during_voting": boolean,"min_words": number | null,"mode": Database["public"]['Enums']["event_mode"],"opens_at": string | null,"published_at": string | null,"published_by": string | null,"results_approved_at": string | null,"results_approved_by": string | null,"results_at": string | null,"rules_markdown": string,"scoring_frozen_at": string | null,"scoring_frozen_by": string | null,"scoring_version": number,"slug": string,"status": Database["public"]['Enums']["event_status"],"theme": string | null,"timezone": string,"title": string,"updated_at": string,"voting_closes_at": string | null,"voting_opens_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "allow_author_self_feedback"?: boolean,"allow_judge_entry"?: boolean,"allow_judge_voting"?: boolean,"anon_feedback_visible_during_judging"?: boolean,"created_at"?: string,"created_by": string,"deadline_at"?: string | null,"description"?: string,"id"?: string,"judging_closes_at"?: string | null,"judging_opens_at"?: string | null,"max_pdf_bytes"?: number,"max_words"?: number | null,"members_can_read_during_voting"?: boolean,"min_words"?: number | null,"mode": Database["public"]['Enums']["event_mode"],"opens_at"?: string | null,"published_at"?: string | null,"published_by"?: string | null,"results_approved_at"?: string | null,"results_approved_by"?: string | null,"results_at"?: string | null,"rules_markdown"?: string,"scoring_frozen_at"?: string | null,"scoring_frozen_by"?: string | null,"scoring_version"?: number,"slug": string,"status"?: Database["public"]['Enums']["event_status"],"theme"?: string | null,"timezone"?: string,"title": string,"updated_at"?: string,"voting_closes_at"?: string | null,"voting_opens_at"?: string | null
                  }
                  Update: {
                    "allow_author_self_feedback"?: boolean,"allow_judge_entry"?: boolean,"allow_judge_voting"?: boolean,"anon_feedback_visible_during_judging"?: boolean,"created_at"?: string,"created_by"?: string,"deadline_at"?: string | null,"description"?: string,"id"?: string,"judging_closes_at"?: string | null,"judging_opens_at"?: string | null,"max_pdf_bytes"?: number,"max_words"?: number | null,"members_can_read_during_voting"?: boolean,"min_words"?: number | null,"mode"?: Database["public"]['Enums']["event_mode"],"opens_at"?: string | null,"published_at"?: string | null,"published_by"?: string | null,"results_approved_at"?: string | null,"results_approved_by"?: string | null,"results_at"?: string | null,"rules_markdown"?: string,"scoring_frozen_at"?: string | null,"scoring_frozen_by"?: string | null,"scoring_version"?: number,"slug"?: string,"status"?: Database["public"]['Enums']["event_status"],"theme"?: string | null,"timezone"?: string,"title"?: string,"updated_at"?: string,"voting_closes_at"?: string | null,"voting_opens_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "events_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "events_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "v_public_profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "events_published_by_fkey"
      columns: ["published_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "events_published_by_fkey"
      columns: ["published_by"]
isOneToOne: false
      referencedRelation: "v_public_profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "events_results_approved_by_fkey"
      columns: ["results_approved_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "events_results_approved_by_fkey"
      columns: ["results_approved_by"]
isOneToOne: false
      referencedRelation: "v_public_profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "events_scoring_frozen_by_fkey"
      columns: ["scoring_frozen_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "events_scoring_frozen_by_fkey"
      columns: ["scoring_frozen_by"]
isOneToOne: false
      referencedRelation: "v_public_profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"hall_entries": {
                  Row: {
                    "consent_status": Database["public"]['Enums']["hall_consent_status"],"consent_updated_at": string | null,"created_at": string,"display_mode": Database["public"]['Enums']["hall_display_mode"],"event_id": string,"id": string,"include_story_file": boolean,"pseudonym": string | null,"published_at": string | null,"published_by": string | null,"recognition_tier": Database["public"]['Enums']["hall_recognition_tier"],"submission_id": string,"updated_at": string,"withdrawn_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "consent_status"?: Database["public"]['Enums']["hall_consent_status"],"consent_updated_at"?: string | null,"created_at"?: string,"display_mode"?: Database["public"]['Enums']["hall_display_mode"],"event_id": string,"id"?: string,"include_story_file"?: boolean,"pseudonym"?: string | null,"published_at"?: string | null,"published_by"?: string | null,"recognition_tier": Database["public"]['Enums']["hall_recognition_tier"],"submission_id": string,"updated_at"?: string,"withdrawn_at"?: string | null
                  }
                  Update: {
                    "consent_status"?: Database["public"]['Enums']["hall_consent_status"],"consent_updated_at"?: string | null,"created_at"?: string,"display_mode"?: Database["public"]['Enums']["hall_display_mode"],"event_id"?: string,"id"?: string,"include_story_file"?: boolean,"pseudonym"?: string | null,"published_at"?: string | null,"published_by"?: string | null,"recognition_tier"?: Database["public"]['Enums']["hall_recognition_tier"],"submission_id"?: string,"updated_at"?: string,"withdrawn_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "hall_entries_event_id_submission_id_fkey"
      columns: ["event_id","submission_id"]
isOneToOne: false
      referencedRelation: "submissions"
      referencedColumns: ["event_id","id"]
    },{
      foreignKeyName: "hall_entries_event_id_submission_id_fkey"
      columns: ["event_id","submission_id"]
isOneToOne: false
      referencedRelation: "v_event_submissions"
      referencedColumns: ["event_id","id"]
    },{
      foreignKeyName: "hall_entries_published_by_fkey"
      columns: ["published_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "hall_entries_published_by_fkey"
      columns: ["published_by"]
isOneToOne: false
      referencedRelation: "v_public_profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "anonymized_at": string | null,"avatar_url": string | null,"created_at": string,"deactivated_at": string | null,"deactivated_reason": string | null,"id": string,"role": Database["public"]['Enums']["user_role"],"updated_at": string,"username": string
                  }
                  ComputedFields: never
                  Insert: {
                    "anonymized_at"?: string | null,"avatar_url"?: string | null,"created_at"?: string,"deactivated_at"?: string | null,"deactivated_reason"?: string | null,"id": string,"role"?: Database["public"]['Enums']["user_role"],"updated_at"?: string,"username": string
                  }
                  Update: {
                    "anonymized_at"?: string | null,"avatar_url"?: string | null,"created_at"?: string,"deactivated_at"?: string | null,"deactivated_reason"?: string | null,"id"?: string,"role"?: Database["public"]['Enums']["user_role"],"updated_at"?: string,"username"?: string
                  }
                  Relationships: [
                    
                  ]
                },"public_feedback": {
                  Row: {
                    "body": string,"created_at": string,"id": string,"moderated_by": string | null,"moderation_reason": string | null,"reviewer_id": string,"status": Database["public"]['Enums']["feedback_status"],"story_id": string | null,"submission_id": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"created_at"?: string,"id"?: string,"moderated_by"?: string | null,"moderation_reason"?: string | null,"reviewer_id": string,"status"?: Database["public"]['Enums']["feedback_status"],"story_id"?: string | null,"submission_id"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "body"?: string,"created_at"?: string,"id"?: string,"moderated_by"?: string | null,"moderation_reason"?: string | null,"reviewer_id"?: string,"status"?: Database["public"]['Enums']["feedback_status"],"story_id"?: string | null,"submission_id"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "public_feedback_moderated_by_fkey"
      columns: ["moderated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "public_feedback_moderated_by_fkey"
      columns: ["moderated_by"]
isOneToOne: false
      referencedRelation: "v_public_profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "public_feedback_reviewer_id_fkey"
      columns: ["reviewer_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "public_feedback_reviewer_id_fkey"
      columns: ["reviewer_id"]
isOneToOne: false
      referencedRelation: "v_public_profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "public_feedback_story_id_fkey"
      columns: ["story_id"]
isOneToOne: false
      referencedRelation: "public_stories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "public_feedback_submission_id_fkey"
      columns: ["submission_id"]
isOneToOne: false
      referencedRelation: "submissions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "public_feedback_submission_id_fkey"
      columns: ["submission_id"]
isOneToOne: false
      referencedRelation: "v_event_submissions"
      referencedColumns: ["id"]
    }
                  ]
                },"public_stories": {
                  Row: {
                    "author_id": string,"content": string,"cover_path": string | null,"created_at": string,"deleted_at": string | null,"id": string,"published_at": string | null,"rejection_reason": string | null,"reviewed_at": string | null,"reviewed_by": string | null,"status": Database["public"]['Enums']["story_status"],"synopsis": string,"tags": (string)[],"title": string,"updated_at": string,"word_count": number
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id": string,"content": string,"cover_path"?: string | null,"created_at"?: string,"deleted_at"?: string | null,"id"?: string,"published_at"?: string | null,"rejection_reason"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["story_status"],"synopsis"?: string,"tags"?: (string)[],"title": string,"updated_at"?: string,"word_count"?: number
                  }
                  Update: {
                    "author_id"?: string,"content"?: string,"cover_path"?: string | null,"created_at"?: string,"deleted_at"?: string | null,"id"?: string,"published_at"?: string | null,"rejection_reason"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["story_status"],"synopsis"?: string,"tags"?: (string)[],"title"?: string,"updated_at"?: string,"word_count"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "public_stories_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "public_stories_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "v_public_profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "public_stories_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "public_stories_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "v_public_profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"reader_votes": {
                  Row: {
                    "created_at": string,"event_id": string,"id": string,"submission_id": string,"voter_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"event_id": string,"id"?: string,"submission_id": string,"voter_id": string
                  }
                  Update: {
                    "created_at"?: string,"event_id"?: string,"id"?: string,"submission_id"?: string,"voter_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "reader_votes_event_id_submission_id_fkey"
      columns: ["event_id","submission_id"]
isOneToOne: false
      referencedRelation: "submissions"
      referencedColumns: ["event_id","id"]
    },{
      foreignKeyName: "reader_votes_event_id_submission_id_fkey"
      columns: ["event_id","submission_id"]
isOneToOne: false
      referencedRelation: "v_event_submissions"
      referencedColumns: ["event_id","id"]
    },{
      foreignKeyName: "reader_votes_voter_id_fkey"
      columns: ["voter_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reader_votes_voter_id_fkey"
      columns: ["voter_id"]
isOneToOne: false
      referencedRelation: "v_public_profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"scoring_change_history": {
                  Row: {
                    "changed_at": string,"changed_by": string,"event_id": string,"id": string,"reason": string,"snapshot": NonNullable<Json>,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "changed_at"?: string,"changed_by": string,"event_id": string,"id"?: string,"reason": string,"snapshot": NonNullable<Json>,"version": number
                  }
                  Update: {
                    "changed_at"?: string,"changed_by"?: string,"event_id"?: string,"id"?: string,"reason"?: string,"snapshot"?: NonNullable<Json>,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "scoring_change_history_changed_by_fkey"
      columns: ["changed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "scoring_change_history_changed_by_fkey"
      columns: ["changed_by"]
isOneToOne: false
      referencedRelation: "v_public_profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "scoring_change_history_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    }
                  ]
                },"special_award_winners": {
                  Row: {
                    "assigned_at": string,"assigned_by": string,"award_id": string,"event_id": string,"explanation": string,"id": string,"submission_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_at"?: string,"assigned_by": string,"award_id": string,"event_id": string,"explanation"?: string,"id"?: string,"submission_id": string
                  }
                  Update: {
                    "assigned_at"?: string,"assigned_by"?: string,"award_id"?: string,"event_id"?: string,"explanation"?: string,"id"?: string,"submission_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "special_award_winners_assigned_by_fkey"
      columns: ["assigned_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "special_award_winners_assigned_by_fkey"
      columns: ["assigned_by"]
isOneToOne: false
      referencedRelation: "v_public_profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "special_award_winners_event_id_award_id_fkey"
      columns: ["event_id","award_id"]
isOneToOne: false
      referencedRelation: "special_awards"
      referencedColumns: ["event_id","id"]
    },{
      foreignKeyName: "special_award_winners_event_id_submission_id_fkey"
      columns: ["event_id","submission_id"]
isOneToOne: false
      referencedRelation: "submissions"
      referencedColumns: ["event_id","id"]
    },{
      foreignKeyName: "special_award_winners_event_id_submission_id_fkey"
      columns: ["event_id","submission_id"]
isOneToOne: false
      referencedRelation: "v_event_submissions"
      referencedColumns: ["event_id","id"]
    }
                  ]
                },"special_awards": {
                  Row: {
                    "description": string,"event_id": string,"id": string,"is_peoples_choice": boolean,"name": string,"slug": string,"sort_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "description"?: string,"event_id": string,"id"?: string,"is_peoples_choice"?: boolean,"name": string,"slug": string,"sort_order"?: number
                  }
                  Update: {
                    "description"?: string,"event_id"?: string,"id"?: string,"is_peoples_choice"?: boolean,"name"?: string,"slug"?: string,"sort_order"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "special_awards_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    }
                  ]
                },"submissions": {
                  Row: {
                    "approved_at": string | null,"cover_path": string | null,"disqualification_reason": string | null,"disqualified_at": string | null,"entry_code": string,"event_id": string,"id": string,"metadata_stripped_at": string | null,"pdf_path": string | null,"pdf_sha256": string | null,"pdf_size_bytes": number | null,"random_sort_key": number,"rejected_at": string | null,"rejection_reason": string | null,"review_notes": string | null,"reviewed_at": string | null,"reviewed_by": string | null,"status": Database["public"]['Enums']["submission_status"],"submitted_at": string,"synopsis": string,"title": string,"updated_at": string,"version": number,"withdrawn_at": string | null,"word_count_checked": number | null,"word_count_reported": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "approved_at"?: string | null,"cover_path"?: string | null,"disqualification_reason"?: string | null,"disqualified_at"?: string | null,"entry_code": string,"event_id": string,"id"?: string,"metadata_stripped_at"?: string | null,"pdf_path"?: string | null,"pdf_sha256"?: string | null,"pdf_size_bytes"?: number | null,"random_sort_key"?: number,"rejected_at"?: string | null,"rejection_reason"?: string | null,"review_notes"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["submission_status"],"submitted_at"?: string,"synopsis"?: string,"title": string,"updated_at"?: string,"version"?: number,"withdrawn_at"?: string | null,"word_count_checked"?: number | null,"word_count_reported"?: number | null
                  }
                  Update: {
                    "approved_at"?: string | null,"cover_path"?: string | null,"disqualification_reason"?: string | null,"disqualified_at"?: string | null,"entry_code"?: string,"event_id"?: string,"id"?: string,"metadata_stripped_at"?: string | null,"pdf_path"?: string | null,"pdf_sha256"?: string | null,"pdf_size_bytes"?: number | null,"random_sort_key"?: number,"rejected_at"?: string | null,"rejection_reason"?: string | null,"review_notes"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["submission_status"],"submitted_at"?: string,"synopsis"?: string,"title"?: string,"updated_at"?: string,"version"?: number,"withdrawn_at"?: string | null,"word_count_checked"?: number | null,"word_count_reported"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "submissions_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "submissions_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "submissions_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "v_public_profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            "v_event_submissions": {
                  Row: {
                    "cover_path": string | null,"entry_code": string,"event_id": string,"id": string,"random_sort_key": number,"status": Database["public"]['Enums']["submission_status"],"synopsis": string,"title": string,"word_count_checked": number | null
                  }
                  ComputedFields: never
                  Insert: {
                           "cover_path"?: string | null,"entry_code"?: string | null,"event_id"?: string | null,"id"?: string | null,"random_sort_key"?: number | null,"status"?: Database["public"]['Enums']["submission_status"] | null,"synopsis"?: string | null,"title"?: string | null,"word_count_checked"?: number | null
                         }
                        Update: {
                           "cover_path"?: string | null,"entry_code"?: string | null,"event_id"?: string | null,"id"?: string | null,"random_sort_key"?: number | null,"status"?: Database["public"]['Enums']["submission_status"] | null,"synopsis"?: string | null,"title"?: string | null,"word_count_checked"?: number | null
                         }
                        Relationships: [
                    {
      foreignKeyName: "submissions_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    }
                  ]
                },"v_public_profiles": {
                  Row: {
                    "avatar_url": string | null,"id": string,"username": string
                  }
                  ComputedFields: never
                  Insert: {
                           "avatar_url"?: string | null,"id"?: string | null,"username"?: string | null
                         }
                        Update: {
                           "avatar_url"?: string | null,"id"?: string | null,"username"?: string | null
                         }
                        Relationships: [
                    
                  ]
                }
          }
          Functions: {
            "admin_anonymize_user":
{ Args: { "p_reason": string,"p_target_id": string }; Returns: undefined
                           },
"admin_approve_results":
{ Args: { "p_event_id": string,"p_reason"?: string }; Returns: undefined
                           },
"admin_assign_judge":
{ Args: { "p_event_id": string,"p_judge_id": string,"p_reason"?: string }; Returns: undefined
                           },
"admin_assign_special_award_winner":
{ Args: { "p_award_id": string,"p_event_id": string,"p_explanation"?: string,"p_submission_id": string }; Returns: string
                           },
"admin_calculate_results":
{ Args: { "p_event_id": string }; Returns: number
                           },
"admin_create_event":
{ Args: { "p_description"?: string,"p_mode": Database["public"]['Enums']["event_mode"],"p_rules_markdown"?: string,"p_slug": string,"p_theme"?: string,"p_timezone"?: string,"p_title": string }; Returns: string
                           },
"admin_create_hall_entry":
{ Args: { "p_event_id": string,"p_submission_id": string,"p_tier": Database["public"]['Enums']["hall_recognition_tier"] }; Returns: string
                           },
"admin_deactivate_user":
{ Args: { "p_reason": string,"p_target_id": string }; Returns: undefined
                           },
"admin_delete_special_award":
{ Args: { "p_award_id": string,"p_event_id": string }; Returns: undefined
                           },
"admin_extend_event_deadline":
{ Args: { "p_event_id": string,"p_new_deadline_at": string,"p_reason": string }; Returns: undefined
                           },
"admin_freeze_scoring":
{ Args: { "p_event_id": string,"p_reason"?: string }; Returns: undefined
                           },
"admin_lookup_feedback_owner":
{ Args: { "p_feedback_id": string,"p_reason": string }; Returns: {
              "avatar_url": string,"profile_id": string,"username": string
            }[]
                           },
"admin_lookup_submission_owner":
{ Args: { "p_reason": string,"p_submission_id": string }; Returns: {
              "avatar_url": string,"profile_id": string,"username": string
            }[]
                           },
"admin_moderate_feedback":
{ Args: { "p_feedback_id": string,"p_is_anonymous": boolean,"p_reason": string,"p_status": Database["public"]['Enums']["feedback_status"] }; Returns: undefined
                           },
"admin_moderate_story":
{ Args: { "p_decision": Database["public"]['Enums']["story_status"],"p_reason"?: string,"p_story_id": string }; Returns: undefined
                           },
"admin_publish_hall_entry":
{ Args: { "p_hall_entry_id": string }; Returns: undefined
                           },
"admin_publish_results":
{ Args: { "p_event_id": string }; Returns: undefined
                           },
"admin_reactivate_user":
{ Args: { "p_reason": string,"p_target_id": string }; Returns: undefined
                           },
"admin_remove_judge":
{ Args: { "p_event_id": string,"p_judge_id": string,"p_reason": string }; Returns: undefined
                           },
"admin_replace_criteria":
{ Args: { "p_criteria": Json,"p_event_id": string }; Returns: undefined
                           },
"admin_review_submission":
{ Args: { "p_decision": Database["public"]['Enums']["submission_status"],"p_reason"?: string,"p_review_notes"?: string,"p_submission_id": string,"p_word_count_checked"?: number }; Returns: undefined
                           },
"admin_set_event_scoring":
{ Args: { "p_event_id": string,"p_judge_weight": number,"p_reader_weight": number,"p_tie_break_criteria"?: (string)[],"p_tie_break_mode": Database["public"]['Enums']["tie_break_mode"],"p_votes_per_member": number }; Returns: undefined
                           },
"admin_set_user_role":
{ Args: { "p_new_role": Database["public"]['Enums']["user_role"],"p_reason": string,"p_target_id": string }; Returns: undefined
                           },
"admin_transition_event_status":
{ Args: { "p_event_id": string,"p_reason"?: string,"p_target": Database["public"]['Enums']["event_status"] }; Returns: undefined
                           },
"admin_update_event":
{ Args: { "p_deadline_at": string,"p_description": string,"p_event_id": string,"p_judging_closes_at": string,"p_judging_opens_at": string,"p_max_words": number,"p_min_words": number,"p_opens_at": string,"p_reason"?: string,"p_results_at": string,"p_rules_markdown": string,"p_theme": string,"p_timezone": string,"p_title": string,"p_voting_closes_at": string,"p_voting_opens_at": string }; Returns: undefined
                           },
"admin_update_message_status":
{ Args: { "p_message_id": string,"p_status": Database["public"]['Enums']["admin_message_status"] }; Returns: undefined
                           },
"admin_upsert_announcement":
{ Args: { "p_body": string,"p_id": string,"p_pinned"?: boolean,"p_publish"?: boolean,"p_title": string }; Returns: string
                           },
"admin_upsert_special_award":
{ Args: { "p_description"?: string,"p_event_id": string,"p_is_peoples_choice"?: boolean,"p_name": string,"p_slug": string,"p_sort_order"?: number }; Returns: string
                           },
"cast_vote":
{ Args: { "p_submission_id": string }; Returns: undefined
                           },
"create_admin_message":
{ Args: { "p_body": string,"p_subject": string }; Returns: string
                           },
"create_submission_upload_session":
{ Args: { "p_event_id": string,"p_expected_size_bytes": number }; Returns: {
              "expires_at": string,"quarantine_path": string,"token": string
            }[]
                           },
"get_my_profile":
{ Args: Record<PropertyKey, never>; Returns: {
              "avatar_url": string,"created_at": string,"deactivated_at": string,"id": string,"role": Database["public"]['Enums']["user_role"],"username": string
            }[]
                           },
"get_my_submission_judge_comments":
{ Args: { "p_submission_id": string }; Returns: {
              "comment": string,"total_score": number
            }[]
                           },
"get_my_submissions":
{ Args: Record<PropertyKey, never>; Returns: {
              "entry_code": string,"event_id": string,"rejection_reason": string,"status": Database["public"]['Enums']["submission_status"],"submission_id": string,"submitted_at": string,"synopsis": string,"title": string,"version": number
            }[]
                           },
"get_revealed_submission_authors":
{ Args: { "p_event_id": string }; Returns: {
              "author_id": string,"avatar_url": string,"submission_id": string,"username": string
            }[]
                           },
"judge_list_assignments":
{ Args: Record<PropertyKey, never>; Returns: {
              "approved_entry_count": number,"event_id": string,"judging_closes_at": string,"judging_opens_at": string,"slug": string,"status": Database["public"]['Enums']["event_status"],"submitted_eval_count": number,"title": string
            }[]
                           },
"post_anonymous_feedback":
{ Args: { "p_body": string,"p_submission_id": string }; Returns: string
                           },
"post_public_feedback":
{ Args: { "p_body": string,"p_story_id": string,"p_submission_id": string }; Returns: string
                           },
"reply_admin_message":
{ Args: { "p_body": string,"p_message_id": string }; Returns: string
                           },
"save_evaluation":
{ Args: { "p_comment": string,"p_event_id": string,"p_scores": Json,"p_submission_id": string,"p_submit"?: boolean }; Returns: string
                           },
"service_finalize_submission_upload":
{ Args: { "p_pdf_sha256": string,"p_pdf_size_bytes": number,"p_synopsis": string,"p_title": string,"p_upload_token": string,"p_uploader_id": string,"p_word_count_reported": number }; Returns: {
              "event_id": string,"pdf_path": string,"submission_id": string
            }[]
                           },
"set_hall_consent":
{ Args: { "p_consent": Database["public"]['Enums']["hall_consent_status"],"p_display_mode"?: Database["public"]['Enums']["hall_display_mode"],"p_hall_entry_id": string,"p_include_story_file"?: boolean,"p_pseudonym"?: string }; Returns: undefined
                           },
"submit_story_for_review":
{ Args: { "p_story_id": string }; Returns: undefined
                           },
"upsert_story_draft":
{ Args: { "p_content": string,"p_cover_path"?: string,"p_story_id": string,"p_synopsis": string,"p_tags"?: (string)[],"p_title": string,"p_word_count"?: number }; Returns: string
                           },
"withdraw_submission":
{ Args: { "p_submission_id": string }; Returns: undefined
                           }
          }
          Enums: {
            "admin_message_status": "open"|"in_progress"|"resolved"|"closed","event_mode": "public"|"anonymous","event_status": "draft"|"open"|"submission_closed"|"judging"|"voting"|"results_pending"|"results_published"|"archived"|"cancelled","feedback_status": "visible"|"flagged"|"hidden"|"deleted","hall_consent_status": "not_requested"|"pending"|"granted"|"declined"|"withdrawn","hall_display_mode": "username"|"pseudonym","hall_recognition_tier": "champion"|"runner_up"|"third"|"top_10"|"special_award","story_status": "draft"|"pending"|"published"|"rejected","submission_status": "draft"|"pending_review"|"approved"|"rejected"|"withdrawn"|"disqualified","tie_break_mode": "shared_rank"|"criteria_priority","user_role": "member"|"admin"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "admin_message_status": ["open", "in_progress", "resolved", "closed"],"event_mode": ["public", "anonymous"],"event_status": ["draft", "open", "submission_closed", "judging", "voting", "results_pending", "results_published", "archived", "cancelled"],"feedback_status": ["visible", "flagged", "hidden", "deleted"],"hall_consent_status": ["not_requested", "pending", "granted", "declined", "withdrawn"],"hall_display_mode": ["username", "pseudonym"],"hall_recognition_tier": ["champion", "runner_up", "third", "top_10", "special_award"],"story_status": ["draft", "pending", "published", "rejected"],"submission_status": ["draft", "pending_review", "approved", "rejected", "withdrawn", "disqualified"],"tie_break_mode": ["shared_rank", "criteria_priority"],"user_role": ["member", "admin"]
          }
        }
} as const
