module Profile exposing (Msg, update, view)

{-| Who the player is: a name and a character. Used on the home screen and by guests arriving from an invitation.
-}

import Family
import Html exposing (Html, text)
import Html.Attributes as A
import Html.Events exposing (onClick, onInput)
import Session exposing (Session)
import Words exposing (pick)


type Msg
    = TypedName String
    | PickedFace Family.Face
    | ToggledVoice


update : Msg -> Session -> Session
update msg session =
    case msg of
        TypedName name ->
            { session | name = String.left 16 (String.trimLeft name) }

        PickedFace face ->
            { session | face = face }

        ToggledVoice ->
            { session | voice = not session.voice }


view : { voice : Bool } -> Session -> List (Html Msg)
view options session =
    let
        w =
            pick session.lang
    in
    [ Html.label [ A.class "field" ]
        [ Html.span [] [ text (w "आपका नाम" "Your name") ]
        , Html.input
            [ A.value session.name
            , A.placeholder (Session.named { session | name = "" })
            , A.maxlength 16
            , A.autocomplete False
            , A.spellcheck False
            , onInput TypedName
            ]
            []
        ]
    , Html.div [ A.class "field" ]
        [ Html.span [ A.id "pick-face" ] [ text (w "आप कौन बनेंगे?" "Who will you be?") ]
        , Html.div [ A.class "faces", A.attribute "role" "group", A.attribute "aria-labelledby" "pick-face" ]
            (List.map
                (\face ->
                    Html.button
                        [ A.type_ "button"
                        , A.attribute "aria-pressed"
                            (if face == session.face then
                                "true"

                             else
                                "false"
                            )
                        , onClick (PickedFace face)
                        ]
                        [ Html.img [ A.src (Family.picture face), A.alt "" ] []
                        , text (Family.name session.lang face)
                        ]
                )
                Family.all
            )
        ]
    , if options.voice then
        Html.label [ A.class "switch" ]
            [ Html.span [] [ text (w "बोलकर बताएँ" "Speak aloud") ]
            , Html.input [ A.type_ "checkbox", A.checked session.voice, onClick ToggledVoice ] []
            ]

      else
        text ""
    ]
